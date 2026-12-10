from pyspark.ml import PipelineModel


def predict_crimes(prediction_data):

    # Load the complete fitted pipeline from HDFS (saved by train_model.py)
    model = PipelineModel.load("hdfs:///models/crime_model")

    # Preprocessing and prediction happen automatically
    predictions = model.transform(prediction_data)

    return predictions