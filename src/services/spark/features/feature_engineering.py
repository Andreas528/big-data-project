from pyspark.ml.feature import (
    StringIndexer,
    OneHotEncoder,
    VectorAssembler
)

def create_feature_stages():

    # Convert categorical text into numerical indices
    offense_indexer = StringIndexer(
        inputCol="offense_level",
        outputCol="offense_index",
        handleInvalid="keep"
    )

    precinct_indexer = StringIndexer(
        inputCol="precinct",
        outputCol="precinct_index",
        handleInvalid="keep"
    )

    # Convert indices into one-hot encoded vectors
    encoder = OneHotEncoder(
        inputCols=["offense_index", "precinct_index"],
        outputCols=["offense_vector", "precinct_vector"]
    )

    # Combine all features into one vector.
    # handleInvalid="skip": rows with missing weather are left out instead of crashing.
    assembler = VectorAssembler(
        inputCols=[
            "temperature",
            "humidity",
            "precipitation",
            "wind_speed",
            "hour_of_day",
            "day_of_week",
            "month",
            "offense_vector",
            "precinct_vector"
        ],
        outputCol="features",
        handleInvalid="skip"
    )

    return [
        offense_indexer,
        precinct_indexer,
        encoder,
        assembler
    ]
