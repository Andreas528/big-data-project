from pyspark.ml import PipelineModel


def predict_crimes(prediction_data):

    # Load the complete fitted pipeline
    model = PipelineModel.load("models/crime_model")

    # Preprocessing and prediction happen automatically
    predictions = model.transform(prediction_data)

    return predictions