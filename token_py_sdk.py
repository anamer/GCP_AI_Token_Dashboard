import datetime
from google.cloud import monitoring_v3


PROJECT_ID = "your-gcp-project-id"
MODEL_ID = "gemini-4-argon"  # Optional: omit from filter to fetch all models


client = monitoring_v3.MetricServiceClient()
project_name = f"projects/{PROJECT_ID}"


now = datetime.datetime.now(datetime.timezone.utc)
start_time = now - datetime.timedelta(days=7)


interval = monitoring_v3.TimeInterval(
    start_time=start_time,
    end_time=now,
)


# Aggregates DELTA token counts into 1-day buckets per model, location, and token type.
aggregation = monitoring_v3.Aggregation(
    alignment_period={"seconds": 86400},
    per_series_aligner=monitoring_v3.Aggregation.Aligner.ALIGN_SUM,
    cross_series_reducer=monitoring_v3.Aggregation.Reducer.REDUCE_SUM,
    group_by_fields=[
        "resource.label.model_user_id",
        "resource.label.location",
        "metric.label.type",
    ],
)


metric_filter = (
    'metric.type = "aiplatform.googleapis.com/publisher/online_serving/token_count" '
    'AND resource.type = "aiplatform.googleapis.com/PublisherModel" '
    f'AND resource.labels.model_user_id = "{MODEL_ID}"'
)


results = client.list_time_series(
    request={
        "name": project_name,
        "filter": metric_filter,
        "interval": interval,
        "view": monitoring_v3.ListTimeSeriesRequest.TimeSeriesView.FULL,
        "aggregation": aggregation,
    }
)


totals_by_model_and_type = {}
for series in results:
  model = series.resource.labels.get("model_user_id", "unknown")
  location = series.resource.labels.get("location", "unknown")
  token_type = series.metric.labels.get("type", "unknown")
  token_sum = sum(point.value.int64_value for point in series.points)


  key = (model, location, token_type)
  totals_by_model_and_type[key] = (
      totals_by_model_and_type.get(key, 0) + token_sum
  )


for (model, location, token_type), count in sorted(
    totals_by_model_and_type.items()
):
  print(f"{model} | {location} | {token_type}: {count:,}")