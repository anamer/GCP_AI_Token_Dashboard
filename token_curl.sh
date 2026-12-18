PROJECT_ID="your-gcp-project-id"
START_TIME=$(date -u -d '7 days ago' +%Y-%m-%dT%H:%M:%SZ)
END_TIME=$(date -u +%Y-%m-%dT%H:%M:%SZ)


curl -sG \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H "X-Goog-User-Project: ${PROJECT_ID}" \
  --data-urlencode 'filter=metric.type="aiplatform.googleapis.com/publisher/online_serving/token_count" AND resource.type="aiplatform.googleapis.com/PublisherModel"' \
  --data-urlencode "interval.startTime=${START_TIME}" \
  --data-urlencode "interval.endTime=${END_TIME}" \
  --data-urlencode "aggregation.alignmentPeriod=604800s" \
  --data-urlencode "aggregation.perSeriesAligner=ALIGN_SUM" \
  --data-urlencode "aggregation.crossSeriesReducer=REDUCE_SUM" \
  --data-urlencode "aggregation.groupByFields=resource.label.model_user_id" \
  --data-urlencode "aggregation.groupByFields=resource.label.location" \
  --data-urlencode "aggregation.groupByFields=metric.label.type" \
  "https://monitoring.googleapis.com/v3/projects/${PROJECT_ID}/timeSeries"

