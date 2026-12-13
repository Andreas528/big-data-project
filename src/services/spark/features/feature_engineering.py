from pyspark.ml.feature import (
    StringIndexer,
    VectorAssembler
)

def create_feature_stages():

    # Convert each category into one numerical index. The random forest treats an
    # indexed column as a category, so it doesn't need one-hot encoding.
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
            "offense_index",
            "precinct_index"
        ],
        outputCol="features",
        handleInvalid="skip"
    )

    return [
        offense_indexer,
        precinct_indexer,
        assembler
    ]
