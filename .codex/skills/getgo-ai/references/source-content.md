# Extracted source content

Each local competition question may retain authoring provenance:

```json
{
  "sourceContent": {
    "schemaVersion": 1,
    "document": "source-extract/document.json",
    "pages": [10],
    "rawText": "9. Original text...\nA. ...",
    "elements": [
      {
        "id": "p10-text-20",
        "type": "text",
        "page": 10,
        "bbox": [45.0, 457.183, 548.0, 473.0],
        "text": "9. Original text..."
      },
      {
        "id": "p10-image-2",
        "type": "image",
        "page": 10,
        "bbox": [169.25, 501.189, 421.25, 652.389],
        "asset": "source-extract/assets/page-010-image-002.png",
        "sha256": "..."
      }
    ]
  }
}
```

The question map is the maintainable association layer:

```json
{
  "schemaVersion": 1,
  "questions": [
    {
      "questionId": "q30",
      "elementIds": [
        "p10-text-20",
        "p10-text-21",
        "p10-image-2",
        "p10-text-23",
        "p10-text-24",
        "p10-text-25",
        "p10-text-26"
      ]
    }
  ]
}
```

Include all question lines, choices, and figures. Exclude page headers, footers, answer-writing rules, and neighboring questions. A question spanning pages may list elements from both pages.

`sourceContent` is intentionally removed by `sanitizeContentV2Question`; it supports authoring, reparsing, auditing, and bug repair without increasing the published quiz payload.
