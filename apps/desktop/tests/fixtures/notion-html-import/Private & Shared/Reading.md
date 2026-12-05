---
type: database
---
```database
{
  "properties": [
    {
      "name": "Status",
      "type": "status",
      "options": [
        {
          "name": "Reading",
          "color": "blue"
        }
      ]
    }
  ],
  "views": [
    {
      "id": "table",
      "name": "Table",
      "type": "table"
    },
    {
      "id": "board",
      "name": "Board",
      "type": "board",
      "groupBy": "Status"
    }
  ],
  "title": "Book"
}
```
