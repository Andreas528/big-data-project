from pyspark.ml import Pipeline
from pyspark.ml.regression import RandomForestRegressor

from features.feature_engineering import create_feature_stages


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

    # Save the complete pipeline in HDFS, so the prediction job can load it
    model.write().overwrite().save("hdfs:///models/crime_model")

    return model