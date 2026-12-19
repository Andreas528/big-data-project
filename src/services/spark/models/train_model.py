from datetime import datetime, timezone

from pyspark.ml import Pipeline, PipelineModel
from pyspark.ml.regression import RandomForestRegressor

from features.feature_engineering import create_feature_stages

# The model the prediction jobs load (weather_kafka_avro_stream.py, predict.py)
MODEL_PATH = "hdfs:///models/crime_model"
# The model before the last training, kept so it can be restored by hand
PREVIOUS_MODEL_PATH = "hdfs:///models/crime_model_previous"


def train_model(train_data):

    # Pre-processing stages
    feature_stages = create_feature_stages()

    # ML model
    rf = RandomForestRegressor(
        featuresCol="features",
        labelCol="crime_count",
        predictionCol="predicted_crimes",
        numTrees=100,
        maxDepth=10,
        maxBins=128,  # must be at least the number of precincts
        seed=42
    )

    #Combine in pipeline
    pipeline = Pipeline(stages=feature_stages + [rf])

    #Train the model
    model = pipeline.fit(train_data)

    publish_model(train_data.sparkSession, model)

    return model


def publish_model(spark, model):
    """Save the model next to the live one, check it, then swap it in.

    The stream loads MODEL_PATH for every weather message. Saving straight over
    it (as before) left a half-written model there for the duration of the
    save, and a stream batch that loaded it then failed. Now the new model is
    written to its own folder and only moved to MODEL_PATH once it is complete
    and loads. Moving a folder in HDFS is a single namenode operation, so the
    live path is only missing for the moment between the two renames.
    """
    staging_path = MODEL_PATH + "_staging_" + datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    model.write().overwrite().save(staging_path)

    # Sanity check: don't replace a working model with one that can't be loaded
    PipelineModel.load(staging_path)

    jvm = spark.sparkContext._jvm
    Path = jvm.org.apache.hadoop.fs.Path
    live, previous, staging = Path(MODEL_PATH), Path(PREVIOUS_MODEL_PATH), Path(staging_path)
    fs = live.getFileSystem(spark.sparkContext._jsc.hadoopConfiguration())

    if fs.exists(previous):
        fs.delete(previous, True)
    if fs.exists(live) and not fs.rename(live, previous):
        raise RuntimeError(f"Could not move {MODEL_PATH} to {PREVIOUS_MODEL_PATH}; new model left in {staging_path}")
    if not fs.rename(staging, live):
        # Put the old model back, so the prediction jobs keep working
        if fs.exists(previous):
            fs.rename(previous, live)
        raise RuntimeError(f"Could not move {staging_path} to {MODEL_PATH}; the previous model is still in use")

    print(f"New model saved to {MODEL_PATH}; the previous one is in {PREVIOUS_MODEL_PATH}")
