from pyspark.ml import Pipeline
from pyspark.ml.regression import RandomForestRegressor


def train_model(train_data, stages):

    rf = RandomForestRegressor(
        featuresCol="features",
        labelCol="crime_count",
        predictionCol="predicted_crimes",
        numTrees=100,
        maxDepth=10,
        seed=42
    )

    pipeline = Pipeline(stages=stages + [rf])

    model = pipeline.fit(train_data)

    return model