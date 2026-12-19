#!/usr/bin/env bash
#
# One-time conversion of the single HDFS namenode to two namenodes with
# automatic failover (zookeeper.yaml, journalnodes.yaml, configmap.yaml,
# namenode.yaml). The files and blocks are kept: the existing namenode becomes
# namenode-0 and namenode-1 copies its namespace.
#
# HDFS is unavailable from step 3 until step 6 (a few minutes). Spark jobs and
# the HDFS sink connectors that touch HDFS meanwhile fail and are retried or
# restarted.
#
# Steps:
#   1. Start ZooKeeper and the JournalNodes
#   2. Back up the namenode metadata to $BACKUP_DIR
#   3. Stop the old namenode (its volume is kept)
#   4. Copy the edit log to the JournalNodes (hdfs namenode -initializeSharedEdits)
#   5. Start the two HA namenodes; ZooKeeper makes one active
#   6. Restart the datanodes so they report to both namenodes
#   7. Check the result
#
# Undo: restore the old configmap.yaml and namenode.yaml from git, delete the
# namenode StatefulSet and apply them. The namenode-0 volume still holds a
# complete namespace; the backup is there in case it doesn't.
#
# Usage:
#   ./ha-migrate.sh
# Optional overrides:
#   NAMESPACE=bd-gr-03 BACKUP_DIR=/some/folder ./ha-migrate.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ZOOKEEPER_YAML="${ZOOKEEPER_YAML:-$SCRIPT_DIR/../zookeeper/zookeeper.yaml}"
NAMESPACE="${NAMESPACE:-$(kubectl config view --minify -o jsonpath='{..namespace}' 2>/dev/null || true)}"
NAMESPACE="${NAMESPACE:-default}"
BACKUP_DIR="${BACKUP_DIR:-$PWD}"
PVC="hadoop-namenode-storage-namenode-0"

k() { kubectl -n "$NAMESPACE" "$@"; }
step() { echo; echo "==> $*"; }
fail() { echo "ERROR: $*" >&2; exit 1; }

command -v kubectl >/dev/null 2>&1 || fail "kubectl is missing"
echo "Namespace:  $NAMESPACE"
echo "Backup dir: $BACKUP_DIR"

if [ "$(k get sts namenode -o jsonpath='{.spec.serviceName}' 2>/dev/null)" = "namenode-hl" ]; then
  echo "The namenode StatefulSet already uses the HA setup; nothing to migrate."
  exit 0
fi
k get pvc "$PVC" >/dev/null || fail "Volume $PVC not found"

step "1. Starting ZooKeeper and the JournalNodes"
k apply -f "$ZOOKEEPER_YAML"
k apply -f "$SCRIPT_DIR/journalnodes.yaml"
k rollout status sts/zookeeper --timeout=600s
k rollout status sts/journalnode --timeout=600s

step "2. Backing up the namenode metadata"
mkdir -p "$BACKUP_DIR"
backup="$BACKUP_DIR/namenode-backup-$(date +%Y%m%d-%H%M%S).tar.gz"
# Safe mode stops changes; saveNamespace writes a fresh checkpoint (fsimage)
k exec namenode-0 -- hdfs dfsadmin -safemode enter
k exec namenode-0 -- hdfs dfsadmin -saveNamespace
k exec namenode-0 -- tar czf - -C /hadoop/dfs name > "$backup"
tar -tzf "$backup" | grep -q "name/current/VERSION" || fail "Backup $backup is incomplete"
echo "Saved $backup ($(du -h "$backup" | cut -f1))"

step "3. Stopping the old namenode (its volume is kept)"
# The old StatefulSet deletes its volumes when it is deleted; switch that off first
k patch sts namenode --type merge \
  -p '{"spec":{"persistentVolumeClaimRetentionPolicy":{"whenDeleted":"Retain","whenScaled":"Retain"}}}'
for _ in $(seq 1 30); do
  [ -z "$(k get pvc "$PVC" -o jsonpath='{.metadata.ownerReferences}')" ] && break
  sleep 2
done
[ -z "$(k get pvc "$PVC" -o jsonpath='{.metadata.ownerReferences}')" ] \
  || fail "$PVC still belongs to the StatefulSet; not deleting it"
k scale sts namenode --replicas=0
k wait --for=delete pod/namenode-0 --timeout=300s || true
k delete sts namenode
k get pvc "$PVC" >/dev/null || fail "$PVC is gone"

step "4. Copying the edit log to the JournalNodes"
k apply -f "$SCRIPT_DIR/configmap.yaml"
k delete job namenode-init-shared-edits --ignore-not-found
k apply -f - <<EOF
apiVersion: batch/v1
kind: Job
metadata:
  name: namenode-init-shared-edits
spec:
  backoffLimit: 0
  template:
    spec:
      restartPolicy: Never
      containers:
        - name: init
          image: bde2020/hadoop-namenode:2.0.0-hadoop3.2.1-java8
          args: ["hdfs", "namenode", "-initializeSharedEdits", "-nonInteractive"]
          envFrom:
            - configMapRef:
                name: hadoop-config
          env:
            - name: HDFS_CONF_dfs_ha_namenode_id
              value: namenode-0
          volumeMounts:
            - name: name
              mountPath: /hadoop/dfs/name
      volumes:
        - name: name
          persistentVolumeClaim:
            claimName: $PVC
EOF
if ! k wait --for=condition=complete job/namenode-init-shared-edits --timeout=300s; then
  k logs job/namenode-init-shared-edits --tail=40 || true
  fail "initializeSharedEdits failed; the old namenode can be restored (see Undo above)"
fi
k logs job/namenode-init-shared-edits --tail=5
k delete job namenode-init-shared-edits

step "5. Starting the HA namenodes"
k apply -f "$SCRIPT_DIR/namenode.yaml"
k rollout status sts/namenode --timeout=900s
echo "Waiting for one namenode to become active..."
for _ in $(seq 1 60); do
  active="$(k get pods -l app=namenode,hdfs-ha-state=active -o name)"
  [ "$(echo "$active" | grep -c pod/)" = "1" ] && break
  sleep 5
done
[ -n "$active" ] || fail "No namenode became active; check: kubectl logs namenode-0 -c zkfc"
echo "Active: $active"

step "6. Restarting the datanodes so they report to both namenodes"
k rollout restart sts/datanode
k rollout status sts/datanode --timeout=900s

step "7. Checking the result"
k exec namenode-0 -c namenode -- hdfs haadmin -getAllServiceState
k exec namenode-0 -c namenode -- hdfs dfsadmin -safemode wait
k exec namenode-0 -c namenode -- hdfs dfsadmin -safemode get
k exec namenode-0 -c namenode -- hdfs fsck / 2>/dev/null | grep -E "Total blocks|Missing blocks:|Under-replicated|HEALTHY|CORRUPT"
k get endpoints namenode

step "8. Closing files left open by writers from before the migration"
# Files that were open for writing when the old namenode stopped (e.g. Kafka
# Connect's write-ahead logs in /logs) still point at the datanodes' old
# addresses, so their length can't be read and the writer can't reopen them.
# Lease recovery closes them at their last confirmed length.
open_files="$(k exec namenode-0 -c namenode -- hdfs fsck / -openforwrite 2>/dev/null \
  | awk '/OPENFORWRITE/ {print $1}' | grep '^/' | grep -v '^/+tmp/' || true)"
for f in $open_files; do
  echo "Recovering lease on $f"
  k exec namenode-0 -c namenode -- hdfs debug recoverLease -path "$f" -retries 10 2>&1 | grep -E "SUCCEEDED|failed" || true
done
[ -n "$open_files" ] || echo "No files left open"

# Restart every connector task, not only failed ones: an HDFS sink task can
# report RUNNING while it keeps retrying a lease it held on the old namenode.
if k get deploy kafka-connect >/dev/null 2>&1; then
  for c in $(k exec deploy/kafka-connect -- curl -s localhost:8083/connectors | tr -d '[]"' | tr ',' ' '); do
    k exec deploy/kafka-connect -- curl -s -o /dev/null -X POST \
      "localhost:8083/connectors/$c/restart?includeTasks=true" || true
  done
  echo "Restarted all connector tasks"
fi

echo
echo "Done. Backup: $backup"
