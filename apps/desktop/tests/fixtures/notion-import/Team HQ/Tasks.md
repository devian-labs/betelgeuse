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
          "name": "Done",
          "color": "gray"
        },
        {
          "name": "Todo",
          "color": "brown"
        }
      ]
    },
    {
      "name": "Due Date",
      "type": "date"
    },
    {
      "name": "Done?",
      "type": "checkbox"
    },
    {
      "name": "Project",
      "type": "select",
      "options": [
        {
          "name": "Launch",
          "color": "gray"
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
    },
    {
      "id": "calendar",
      "name": "Calendar",
      "type": "calendar",
      "dateProperty": "Due Date"
    }
  ]
}
```
