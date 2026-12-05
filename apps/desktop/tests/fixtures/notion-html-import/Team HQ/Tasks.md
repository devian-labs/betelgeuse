---
type: database
icon: lucide:ListChecks:orange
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
          "color": "green"
        },
        {
          "name": "To Do",
          "color": "default"
        }
      ]
    },
    {
      "name": "Priority",
      "type": "select",
      "options": [
        {
          "name": "High",
          "color": "red"
        },
        {
          "name": "Low",
          "color": "blue"
        }
      ]
    },
    {
      "name": "Tags",
      "type": "multi_select",
      "options": [
        {
          "name": "Docs",
          "color": "green"
        },
        {
          "name": "Web",
          "color": "default"
        }
      ]
    },
    {
      "name": "Due",
      "type": "date"
    },
    {
      "name": "Done",
      "type": "checkbox"
    },
    {
      "name": "Budget",
      "type": "number",
      "format": "rupee"
    },
    {
      "name": "Project",
      "type": "text"
    },
    {
      "name": "Owner",
      "type": "select",
      "options": [
        {
          "name": "Ada",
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
      "dateProperty": "Due"
    }
  ]
}
```
