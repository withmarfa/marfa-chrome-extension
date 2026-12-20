import type { components } from '@withmarfa/client';

/** The types Marfa 0.0.159 ships that the extension saves as, as `GET /types` lists them. */
export const SHIPPED: components['schemas']['ListedType'][] = [
  {
    "id": "core.bookmark",
    "label": "Bookmark",
    "fields": {
      "url": {
        "type": "url",
        "label": "URL"
      },
      "body": {
        "type": "string"
      },
      "title": {
        "type": "string"
      },
      "description": {
        "type": "string"
      },
      "source_url": {
        "type": "url",
        "label": "Source URL"
      },
      "source_title": {
        "type": "string"
      },
      "author": {
        "type": "string"
      },
      "published_at": {
        "type": "datetime",
        "label": "Published"
      },
      "image_url": {
        "type": "url",
        "label": "Image URL"
      },
      "thumbnail": {
        "type": "thumbnail"
      },
      "language": {
        "type": "string",
        "format": "bcp47"
      },
      "notes": {
        "type": "string"
      }
    },
    "version": 1,
    "display_hints": {
      "title_field": "title",
      "body_field": "body",
      "icon": "lucide:bookmark"
    },
    "provenance": {
      "origin": "platform", "plugin": null, "created_by": null
    },
    "own_roles": [],
    "revision": "r1",
    "creatable": true
  },
  {
    "id": "core.media",
    "label": "Media",
    "fields": {
      "title": {
        "type": "string"
      },
      "body": {
        "type": "string"
      },
      "author": {
        "type": "string"
      },
      "url": {
        "type": "url",
        "label": "URL"
      },
      "description": {
        "type": "string"
      },
      "publisher": {
        "type": "string"
      },
      "published_at": {
        "type": "datetime",
        "label": "Published"
      },
      "image_url": {
        "type": "url",
        "label": "Image URL"
      },
      "language": {
        "type": "string",
        "format": "bcp47"
      },
      "progress": {
        "type": "status",
        "status_values": [
          {
            "value": "planned",
            "group": "not_started"
          },
          {
            "value": "started",
            "group": "in_progress"
          },
          {
            "value": "finished",
            "group": "completed"
          },
          {
            "value": "abandoned",
            "group": "canceled"
          }
        ]
      },
      "rating": {
        "type": "integer",
        "minimum": 1,
        "maximum": 5
      },
      "notes": {
        "type": "string"
      },
      "thumbnail": {
        "type": "thumbnail"
      }
    },
    "version": 1,
    "display_hints": {
      "title_field": "title",
      "body_field": "body",
      "icon": "lucide:library-big"
    },
    "provenance": {
      "origin": "platform", "plugin": null, "created_by": null
    },
    "own_roles": [],
    "revision": "r1",
    "creatable": true
  },
  {
    "id": "core.media.article",
    "label": "Article",
    "parent": "core.media",
    "fields": {
      "body": {
        "type": "string"
      },
      "doi": {
        "type": "string",
        "label": "DOI"
      },
      "section": {
        "type": "string"
      },
      "word_count": {
        "type": "integer",
        "label": "Words"
      }
    },
    "version": 1,
    "display_hints": {
      "icon": "lucide:newspaper"
    },
    "provenance": {
      "origin": "platform", "plugin": null, "created_by": null
    },
    "own_roles": [],
    "revision": "r1",
    "creatable": true
  },
  {
    "id": "core.highlight",
    "label": "Highlight",
    "fields": {
      "text": {
        "type": "string"
      },
      "note": {
        "type": "string"
      },
      "color": {
        "type": "enum",
        "enum_values": [
          "yellow",
          "blue",
          "green",
          "pink",
          "orange",
          "purple"
        ]
      },
      "locator_type": {
        "type": "enum",
        "enum_values": [
          "offset",
          "page",
          "time",
          "cfi",
          "order",
          "none"
        ]
      },
      "start_location": {
        "type": "string"
      },
      "end_location": {
        "type": "string"
      },
      "exact": {
        "type": "string",
        "label": "Exact Text"
      },
      "prefix": {
        "type": "string",
        "label": "Text Before"
      },
      "suffix": {
        "type": "string",
        "label": "Text After"
      }
    },
    "version": 1,
    "display_hints": {
      "body_field": "text",
      "name_from_body": false,
      "icon": "lucide:highlighter"
    },
    "provenance": {
      "origin": "platform", "plugin": null, "created_by": null
    },
    "own_roles": [],
    "revision": "r1",
    "creatable": true
  },
  {
    "id": "core.file",
    "label": "File",
    "fields": {
      "blob_ref": {
        "type": "string",
        "label": "Blob Reference"
      },
      "mime_type": {
        "type": "string",
        "label": "MIME Type"
      },
      "title": {
        "type": "string"
      },
      "description": {
        "type": "string"
      },
      "url": {
        "type": "url",
        "label": "URL"
      },
      "source_url": {
        "type": "url",
        "label": "Source URL"
      },
      "author": {
        "type": "string"
      },
      "language": {
        "type": "string",
        "format": "bcp47"
      },
      "notes": {
        "type": "string"
      },
      "extracted_text": {
        "type": "string"
      },
      "executable": {
        "type": "boolean"
      },
      "size_bytes": {
        "type": "integer",
        "label": "Size"
      }
    },
    "version": 1,
    "display_hints": {
      "title_field": "title",
      "icon": "lucide:file"
    },
    "provenance": {
      "origin": "platform", "plugin": null, "created_by": null
    },
    "own_roles": [],
    "revision": "r1",
    "creatable": true
  },
  {
    "id": "core.file.image",
    "label": "Image",
    "parent": "core.file",
    "fields": {
      "width": {
        "type": "integer"
      },
      "height": {
        "type": "integer"
      },
      "latitude": {
        "type": "number"
      },
      "longitude": {
        "type": "number"
      },
      "altitude": {
        "type": "number"
      },
      "thumbnail": {
        "type": "thumbnail"
      }
    },
    "version": 1,
    "display_hints": {
      "icon": "lucide:file-image"
    },
    "provenance": {
      "origin": "platform", "plugin": null, "created_by": null
    },
    "own_roles": [],
    "revision": "r1",
    "creatable": true
  },
  {
    "id": "core.collection",
    "label": "Collection",
    "fields": {
      "title": {
        "type": "string"
      },
      "description": {
        "type": "string"
      }
    },
    "version": 1,
    "display_hints": {
      "title_field": "title",
      "body_field": "description",
      "icon": "lucide:layers"
    },
    "provenance": {
      "origin": "platform", "plugin": null, "created_by": null
    },
    "own_roles": [
      "container"
    ],
    "revision": "r1",
    "creatable": true
  }
] as components['schemas']['ListedType'][];
