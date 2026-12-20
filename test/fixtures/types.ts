import type { components } from '@withmarfa/client';

/**
 * `GET /types` from a test Marfa at 0.0.159, without `description` and `guidance`: the `core.` and `system.`
 * types it ships, each listed with the fields it inherits, and a plugin's `rss.` types, with only their own.
 */
export const SHIPPED: components['schemas']['ListedType'][] = [
  {
    id: 'core.bookmark',
    label: 'Bookmark',
    version: 0,
    fields: {
      url: {
        type: 'url',
        label: 'URL',
      },
      body: {
        type: 'string',
      },
      title: {
        type: 'string',
      },
      description: {
        type: 'string',
      },
      source_url: {
        type: 'url',
        label: 'Source URL',
      },
      source_title: {
        type: 'string',
      },
      author: {
        type: 'string',
      },
      published_at: {
        type: 'datetime',
        label: 'Published',
      },
      image_url: {
        type: 'url',
        label: 'Image URL',
      },
      thumbnail: {
        type: 'thumbnail',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      notes: {
        type: 'string',
      },
    },
    display_hints: {
      title_field: 'title',
      body_field: 'body',
      icon: 'lucide:bookmark',
    },
    merge_policy: {
      fields: {
        body: 'keep_both_copies',
        notes: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    plural: 'Bookmarks',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '0ac553f39f66d3dd50964b38ea1bf8a1abbb620de9e585b697b643ba61286d83',
  },
  {
    id: 'core.collection',
    label: 'Collection',
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      description: {
        type: 'string',
      },
    },
    display_hints: {
      title_field: 'title',
      body_field: 'description',
      icon: 'lucide:layers',
    },
    merge_policy: {
      default: 'last_writer_wins',
    },
    roles: ['container'],
    plural: 'Collections',
    own_roles: ['container'],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: 'ca14be31fb77bf6b6d6fc4cc6e2f6eaa046b4833bdccdbc95d9c78b5aa842866',
  },
  {
    id: 'core.conversation',
    label: 'Conversation',
    version: 0,
    fields: {
      title: {
        type: 'string',
      },
    },
    tables: {
      messages: {
        description: 'The messages of the conversation, kept in the order they were sent.',
        order: 'sent_at',
        columns: {
          author: {
            type: 'string',
            description: 'Who wrote the message, such as a name, a handle or `assistant`.',
            required: true,
          },
          text: {
            type: 'string',
            description:
              'What the message says. A message may have no text and only an attachment.',
            searchable: true,
          },
          sent_at: {
            type: 'datetime',
            description: 'When the message was sent.',
            required: true,
          },
          attachment: {
            type: 'item',
            description: 'A picture or other file the message carries.',
            type_constraints: ['core.file'],
          },
        },
      },
    },
    display_hints: {
      title_field: 'title',
      icon: 'lucide:messages-square',
    },
    merge_policy: {
      default: 'last_writer_wins',
    },
    plural: 'Conversations',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '908e56eb186daf769a5a3ce32562b87d884eee64e7a329e66062ba0da1e6f679',
  },
  {
    id: 'core.entity',
    label: 'Entity',
    version: 0,
    fields: {
      name: {
        type: 'string',
        required: true,
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      description: {
        type: 'string',
      },
      emails: {
        type: 'array',
        items_type: 'object',
        items_fields: {
          value: {
            type: 'email',
            label: 'Email',
            description: 'The email address',
            required: true,
          },
          label: {
            type: 'string',
            description: 'What the entry is for, such as work or home',
          },
        },
      },
      phones: {
        type: 'array',
        label: 'Phone Numbers',
        items_type: 'object',
        items_fields: {
          value: {
            type: 'string',
            label: 'Number',
            description: 'The phone number, in E.164 form where known',
            required: true,
            format: 'phone',
          },
          label: {
            type: 'string',
            description: 'What the entry is for, such as work or home',
          },
        },
      },
      addresses: {
        type: 'array',
        items_type: 'object',
        items_fields: {
          label: {
            type: 'string',
            description: 'What the entry is for, such as work or home',
          },
          street_address: {
            type: 'string',
            description: 'Street line',
          },
          locality: {
            type: 'string',
            description: 'City or town',
          },
          region: {
            type: 'string',
            description: 'State, province, or county',
          },
          postal_code: {
            type: 'string',
            description: 'Postcode or ZIP code',
          },
          country: {
            type: 'string',
            description: 'Country name or code',
          },
        },
      },
      image_url: {
        type: 'url',
        label: 'Image URL',
      },
      thumbnail: {
        type: 'thumbnail',
      },
      legal_name: {
        type: 'string',
      },
      founded: {
        type: 'date',
      },
      notes: {
        type: 'string',
      },
    },
    display_hints: {
      title_field: 'name',
      icon: 'lucide:shapes',
    },
    merge_policy: {
      default: 'last_writer_wins',
    },
    plural: 'Entities',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '283f04b427a0c1c99b7d14524dd15c7cc280aac4e63f90cafa5b34c688011ed7',
  },
  {
    id: 'core.entity.person',
    parent: 'core.entity',
    label: 'Person',
    merge_policy: {
      default: 'last_writer_wins',
    },
    version: 0,
    fields: {
      name: {
        type: 'string',
        required: true,
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      description: {
        type: 'string',
      },
      emails: {
        type: 'array',
        items_type: 'object',
        items_fields: {
          value: {
            type: 'email',
            label: 'Email',
            description: 'The email address',
            required: true,
          },
          label: {
            type: 'string',
            description: 'What the entry is for, such as work or home',
          },
        },
      },
      phones: {
        type: 'array',
        label: 'Phone Numbers',
        items_type: 'object',
        items_fields: {
          value: {
            type: 'string',
            label: 'Number',
            description: 'The phone number, in E.164 form where known',
            required: true,
            format: 'phone',
          },
          label: {
            type: 'string',
            description: 'What the entry is for, such as work or home',
          },
        },
      },
      addresses: {
        type: 'array',
        items_type: 'object',
        items_fields: {
          label: {
            type: 'string',
            description: 'What the entry is for, such as work or home',
          },
          street_address: {
            type: 'string',
            description: 'Street line',
          },
          locality: {
            type: 'string',
            description: 'City or town',
          },
          region: {
            type: 'string',
            description: 'State, province, or county',
          },
          postal_code: {
            type: 'string',
            description: 'Postcode or ZIP code',
          },
          country: {
            type: 'string',
            description: 'Country name or code',
          },
        },
      },
      image_url: {
        type: 'url',
        label: 'Image URL',
      },
      thumbnail: {
        type: 'thumbnail',
      },
      legal_name: {
        type: 'string',
      },
      founded: {
        type: 'date',
      },
      notes: {
        type: 'string',
      },
      given_name: {
        type: 'string',
      },
      family_name: {
        type: 'string',
      },
      middle_name: {
        type: 'string',
      },
      prefix: {
        type: 'string',
      },
      suffix: {
        type: 'string',
      },
      nickname: {
        type: 'string',
      },
      organization: {
        type: 'string',
      },
      job_title: {
        type: 'string',
      },
      department: {
        type: 'string',
      },
      birthday: {
        type: 'date',
      },
      pronouns: {
        type: 'string',
      },
    },
    display_hints: {
      icon: 'lucide:user',
    },
    plural: 'People',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '0ce3f88504abf85666b1ee2796a6c3b9b6a29e66723d2fadf3da7960cf1392a2',
  },
  {
    id: 'core.entity.place',
    parent: 'core.entity',
    label: 'Place',
    version: 0,
    fields: {
      name: {
        type: 'string',
        required: true,
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      description: {
        type: 'string',
      },
      emails: {
        type: 'array',
        items_type: 'object',
        items_fields: {
          value: {
            type: 'email',
            label: 'Email',
            description: 'The email address',
            required: true,
          },
          label: {
            type: 'string',
            description: 'What the entry is for, such as work or home',
          },
        },
      },
      phones: {
        type: 'array',
        label: 'Phone Numbers',
        items_type: 'object',
        items_fields: {
          value: {
            type: 'string',
            label: 'Number',
            description: 'The phone number, in E.164 form where known',
            required: true,
            format: 'phone',
          },
          label: {
            type: 'string',
            description: 'What the entry is for, such as work or home',
          },
        },
      },
      addresses: {
        type: 'array',
        items_type: 'object',
        items_fields: {
          label: {
            type: 'string',
            description: 'What the entry is for, such as work or home',
          },
          street_address: {
            type: 'string',
            description: 'Street line',
          },
          locality: {
            type: 'string',
            description: 'City or town',
          },
          region: {
            type: 'string',
            description: 'State, province, or county',
          },
          postal_code: {
            type: 'string',
            description: 'Postcode or ZIP code',
          },
          country: {
            type: 'string',
            description: 'Country name or code',
          },
        },
      },
      image_url: {
        type: 'url',
        label: 'Image URL',
      },
      thumbnail: {
        type: 'thumbnail',
      },
      legal_name: {
        type: 'string',
      },
      founded: {
        type: 'date',
      },
      notes: {
        type: 'string',
      },
      street_address: {
        type: 'string',
      },
      locality: {
        type: 'string',
      },
      region: {
        type: 'string',
      },
      postal_code: {
        type: 'string',
      },
      country: {
        type: 'string',
        format: 'iso3166',
      },
      timezone: {
        type: 'string',
        label: 'Time Zone',
      },
      latitude: {
        type: 'number',
      },
      longitude: {
        type: 'number',
      },
      altitude: {
        type: 'number',
      },
    },
    display_hints: {
      icon: 'lucide:map-pin',
    },
    merge_policy: {
      default: 'last_writer_wins',
    },
    plural: 'Places',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '710c35879554cfcbfa57afc2186e8c963881796046a52d2621e1334702d4b17c',
  },
  {
    id: 'core.event',
    label: 'Event',
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      description: {
        type: 'string',
      },
      starts_at: {
        type: 'datetime',
        label: 'Starts',
      },
      ends_at: {
        type: 'datetime',
        label: 'Ends',
      },
      duration: {
        type: 'number',
      },
      place: {
        type: 'string',
      },
      latitude: {
        type: 'number',
      },
      longitude: {
        type: 'number',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      precision: {
        type: 'enum',
        enum_values: ['year', 'month', 'day', 'time'],
      },
      status: {
        type: 'enum',
        enum_values: ['tentative', 'confirmed', 'canceled'],
      },
      notes: {
        type: 'string',
      },
      recurrence: {
        type: 'array',
        items_type: 'string',
      },
      all_day: {
        type: 'boolean',
      },
      timezone: {
        type: 'string',
        label: 'Time Zone',
      },
      end_timezone: {
        type: 'string',
        label: 'End Time Zone',
      },
      attendees: {
        type: 'array',
        items_type: 'object',
        items_fields: {
          name: {
            type: 'string',
            description: "The attendee's name as the source gives it",
          },
          email: {
            type: 'email',
            description: "The attendee's email address",
          },
          response: {
            type: 'enum',
            description: "The attendee's reply to the invitation",
            enum_values: ['needs_action', 'accepted', 'declined', 'tentative'],
          },
        },
      },
      original_starts_at: {
        type: 'datetime',
        label: 'Original Start',
      },
    },
    display_hints: {
      title_field: 'title',
      body_field: 'description',
      icon: 'lucide:calendar',
    },
    merge_policy: {
      fields: {
        notes: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    plural: 'Events',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: 'c238307e60accbee66573811550ef46c488eab79b4d874cda188ef40a8b89180',
  },
  {
    id: 'core.file',
    label: 'File',
    version: 0,
    fields: {
      blob_ref: {
        type: 'string',
        label: 'Blob Reference',
        required: true,
      },
      mime_type: {
        type: 'string',
        label: 'MIME Type',
        required: true,
      },
      title: {
        type: 'string',
      },
      description: {
        type: 'string',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      source_url: {
        type: 'url',
        label: 'Source URL',
      },
      author: {
        type: 'string',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      notes: {
        type: 'string',
      },
      extracted_text: {
        type: 'string',
      },
      executable: {
        type: 'boolean',
      },
      size_bytes: {
        type: 'integer',
        label: 'Size',
      },
    },
    display_hints: {
      title_field: 'title',
      icon: 'lucide:file',
    },
    merge_policy: {
      default: 'last_writer_wins',
    },
    plural: 'Files',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '0975085e0ce78e939366db9e3e329a5a7e4642b9b98e5a93ec683508fa2fa495',
  },
  {
    id: 'core.file.audio',
    parent: 'core.file',
    label: 'Audio',
    merge_policy: {
      default: 'last_writer_wins',
    },
    version: 0,
    fields: {
      blob_ref: {
        type: 'string',
        label: 'Blob Reference',
        required: true,
      },
      mime_type: {
        type: 'string',
        label: 'MIME Type',
        required: true,
      },
      title: {
        type: 'string',
      },
      description: {
        type: 'string',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      source_url: {
        type: 'url',
        label: 'Source URL',
      },
      author: {
        type: 'string',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      notes: {
        type: 'string',
      },
      extracted_text: {
        type: 'string',
      },
      executable: {
        type: 'boolean',
      },
      size_bytes: {
        type: 'integer',
        label: 'Size',
      },
      duration: {
        type: 'number',
      },
    },
    display_hints: {
      icon: 'lucide:file-music',
    },
    plural: 'Audio',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '48d66d5918675c74659b2a7dba65fb9bf169f0dcc1ceea6ae33a00f374b99177',
  },
  {
    id: 'core.file.image',
    parent: 'core.file',
    label: 'Image',
    version: 0,
    fields: {
      blob_ref: {
        type: 'string',
        label: 'Blob Reference',
        required: true,
      },
      mime_type: {
        type: 'string',
        label: 'MIME Type',
        required: true,
      },
      title: {
        type: 'string',
      },
      description: {
        type: 'string',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      source_url: {
        type: 'url',
        label: 'Source URL',
      },
      author: {
        type: 'string',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      notes: {
        type: 'string',
      },
      extracted_text: {
        type: 'string',
      },
      executable: {
        type: 'boolean',
      },
      size_bytes: {
        type: 'integer',
        label: 'Size',
      },
      width: {
        type: 'integer',
      },
      height: {
        type: 'integer',
      },
      latitude: {
        type: 'number',
      },
      longitude: {
        type: 'number',
      },
      altitude: {
        type: 'number',
      },
      thumbnail: {
        type: 'thumbnail',
      },
    },
    display_hints: {
      icon: 'lucide:file-image',
    },
    merge_policy: {
      default: 'last_writer_wins',
    },
    plural: 'Images',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '7eac86b143c1a6bc3bd9e33fb59d9d8f7ed9eba710454a9cd606235afe1dad53',
  },
  {
    id: 'core.file.video',
    parent: 'core.file',
    label: 'Video',
    version: 0,
    fields: {
      blob_ref: {
        type: 'string',
        label: 'Blob Reference',
        required: true,
      },
      mime_type: {
        type: 'string',
        label: 'MIME Type',
        required: true,
      },
      title: {
        type: 'string',
      },
      description: {
        type: 'string',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      source_url: {
        type: 'url',
        label: 'Source URL',
      },
      author: {
        type: 'string',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      notes: {
        type: 'string',
      },
      extracted_text: {
        type: 'string',
      },
      executable: {
        type: 'boolean',
      },
      size_bytes: {
        type: 'integer',
        label: 'Size',
      },
      width: {
        type: 'integer',
      },
      height: {
        type: 'integer',
      },
      duration: {
        type: 'number',
      },
      latitude: {
        type: 'number',
      },
      longitude: {
        type: 'number',
      },
      altitude: {
        type: 'number',
      },
    },
    display_hints: {
      icon: 'lucide:file-video-camera',
    },
    merge_policy: {
      default: 'last_writer_wins',
    },
    plural: 'Videos',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '15bb7ea16d96f0b8ba8f9b023ba2d338cebc8508fd336c3131df8c2c1f5b8553',
  },
  {
    id: 'core.file.webpage',
    parent: 'core.file',
    label: 'Web Page',
    version: 0,
    fields: {
      blob_ref: {
        type: 'string',
        label: 'Blob Reference',
        required: true,
      },
      mime_type: {
        type: 'string',
        label: 'MIME Type',
        required: true,
      },
      title: {
        type: 'string',
      },
      description: {
        type: 'string',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      source_url: {
        type: 'url',
        label: 'Source URL',
      },
      author: {
        type: 'string',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      notes: {
        type: 'string',
      },
      extracted_text: {
        type: 'string',
      },
      executable: {
        type: 'boolean',
      },
      size_bytes: {
        type: 'integer',
        label: 'Size',
      },
    },
    display_hints: {
      title_field: 'title',
      icon: 'lucide:globe',
    },
    merge_policy: {
      default: 'last_writer_wins',
    },
    plural: 'Web Pages',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: 'fb056f7ce0257b668c4f6978690e5f89cad79349054492eb624b4459bb00952c',
  },
  {
    id: 'core.highlight',
    label: 'Highlight',
    version: 0,
    fields: {
      text: {
        type: 'string',
        required: true,
      },
      note: {
        type: 'string',
      },
      color: {
        type: 'enum',
        enum_values: ['yellow', 'blue', 'green', 'pink', 'orange', 'purple'],
      },
      locator_type: {
        type: 'enum',
        enum_values: ['offset', 'page', 'time', 'cfi', 'order', 'none'],
      },
      start_location: {
        type: 'string',
        searchable: false,
      },
      end_location: {
        type: 'string',
        searchable: false,
      },
      exact: {
        type: 'string',
        label: 'Exact Text',
        searchable: false,
      },
      prefix: {
        type: 'string',
        label: 'Text Before',
        searchable: false,
      },
      suffix: {
        type: 'string',
        label: 'Text After',
        searchable: false,
      },
    },
    display_hints: {
      body_field: 'text',
      name_from_body: false,
      icon: 'lucide:highlighter',
    },
    merge_policy: {
      fields: {
        note: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    plural: 'Highlights',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '7c7fd565b80bda984cf1733d95b5331f5c2eb50abd7198b025d3f7f30db1b62c',
  },
  {
    id: 'core.media',
    label: 'Media',
    merge_policy: {
      fields: {
        body: 'keep_both_copies',
        notes: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      body: {
        type: 'string',
      },
      author: {
        type: 'string',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      description: {
        type: 'string',
      },
      publisher: {
        type: 'string',
      },
      published_at: {
        type: 'datetime',
        label: 'Published',
      },
      image_url: {
        type: 'url',
        label: 'Image URL',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      progress: {
        type: 'status',
        status_values: [
          {
            value: 'planned',
            group: 'not_started',
          },
          {
            value: 'started',
            group: 'in_progress',
          },
          {
            value: 'finished',
            group: 'completed',
          },
          {
            value: 'abandoned',
            group: 'canceled',
          },
        ],
      },
      rating: {
        type: 'integer',
        minimum: 1,
        maximum: 5,
      },
      notes: {
        type: 'string',
      },
      thumbnail: {
        type: 'thumbnail',
      },
    },
    display_hints: {
      title_field: 'title',
      body_field: 'body',
      icon: 'lucide:library-big',
    },
    plural: 'Media',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '535cbdbcdb621be942d5230a30f21449f30d28025947b4a798d5cee17722d36b',
  },
  {
    id: 'core.media.album',
    parent: 'core.media',
    label: 'Album',
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      body: {
        type: 'string',
      },
      author: {
        type: 'string',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      description: {
        type: 'string',
      },
      publisher: {
        type: 'string',
      },
      published_at: {
        type: 'datetime',
        label: 'Published',
      },
      image_url: {
        type: 'url',
        label: 'Image URL',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      progress: {
        type: 'status',
        status_values: [
          {
            value: 'planned',
            group: 'not_started',
          },
          {
            value: 'started',
            group: 'in_progress',
          },
          {
            value: 'finished',
            group: 'completed',
          },
          {
            value: 'abandoned',
            group: 'canceled',
          },
        ],
      },
      rating: {
        type: 'integer',
        minimum: 1,
        maximum: 5,
      },
      notes: {
        type: 'string',
      },
      thumbnail: {
        type: 'thumbnail',
      },
      release_type: {
        type: 'string',
      },
      num_tracks: {
        type: 'integer',
        label: 'Tracks',
      },
    },
    display_hints: {
      icon: 'lucide:disc-3',
    },
    merge_policy: {
      fields: {
        body: 'keep_both_copies',
        notes: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    roles: ['container'],
    plural: 'Albums',
    own_roles: ['container'],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '97b7ddfe93e9b9e4b0c3f4493a42e7456a8d5d5b4af25f9a710db7c64f7632fa',
  },
  {
    id: 'core.media.article',
    parent: 'core.media',
    label: 'Article',
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      body: {
        type: 'string',
      },
      author: {
        type: 'string',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      description: {
        type: 'string',
      },
      publisher: {
        type: 'string',
      },
      published_at: {
        type: 'datetime',
        label: 'Published',
      },
      image_url: {
        type: 'url',
        label: 'Image URL',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      progress: {
        type: 'status',
        status_values: [
          {
            value: 'planned',
            group: 'not_started',
          },
          {
            value: 'started',
            group: 'in_progress',
          },
          {
            value: 'finished',
            group: 'completed',
          },
          {
            value: 'abandoned',
            group: 'canceled',
          },
        ],
      },
      rating: {
        type: 'integer',
        minimum: 1,
        maximum: 5,
      },
      notes: {
        type: 'string',
      },
      thumbnail: {
        type: 'thumbnail',
      },
      doi: {
        type: 'string',
        label: 'DOI',
      },
      section: {
        type: 'string',
      },
      word_count: {
        type: 'integer',
        label: 'Words',
      },
    },
    display_hints: {
      icon: 'lucide:newspaper',
    },
    merge_policy: {
      fields: {
        body: 'keep_both_copies',
        notes: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    plural: 'Articles',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: 'e405c5325d619b86c929f5b168d04cc03d33297c00125638e30191b50a305767',
  },
  {
    id: 'core.media.book',
    parent: 'core.media',
    label: 'Book',
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      body: {
        type: 'string',
      },
      author: {
        type: 'string',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      description: {
        type: 'string',
      },
      publisher: {
        type: 'string',
      },
      published_at: {
        type: 'datetime',
        label: 'Published',
      },
      image_url: {
        type: 'url',
        label: 'Image URL',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      progress: {
        type: 'status',
        status_values: [
          {
            value: 'planned',
            group: 'not_started',
          },
          {
            value: 'started',
            group: 'in_progress',
          },
          {
            value: 'finished',
            group: 'completed',
          },
          {
            value: 'abandoned',
            group: 'canceled',
          },
        ],
      },
      rating: {
        type: 'integer',
        minimum: 1,
        maximum: 5,
      },
      notes: {
        type: 'string',
      },
      thumbnail: {
        type: 'thumbnail',
      },
      isbn: {
        type: 'string',
        label: 'ISBN',
      },
      page_count: {
        type: 'integer',
        label: 'Pages',
      },
      edition: {
        type: 'string',
      },
    },
    display_hints: {
      icon: 'lucide:book-open',
    },
    merge_policy: {
      fields: {
        body: 'keep_both_copies',
        notes: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    plural: 'Books',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: 'd28e7685f243e9153ca7330e98c97f09705cff563d8bb9006c28650c9c1ebfc8',
  },
  {
    id: 'core.media.episode',
    parent: 'core.media',
    label: 'Episode',
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      body: {
        type: 'string',
      },
      author: {
        type: 'string',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      description: {
        type: 'string',
      },
      publisher: {
        type: 'string',
      },
      published_at: {
        type: 'datetime',
        label: 'Published',
      },
      image_url: {
        type: 'url',
        label: 'Image URL',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      progress: {
        type: 'status',
        status_values: [
          {
            value: 'planned',
            group: 'not_started',
          },
          {
            value: 'started',
            group: 'in_progress',
          },
          {
            value: 'finished',
            group: 'completed',
          },
          {
            value: 'abandoned',
            group: 'canceled',
          },
        ],
      },
      rating: {
        type: 'integer',
        minimum: 1,
        maximum: 5,
      },
      notes: {
        type: 'string',
      },
      thumbnail: {
        type: 'thumbnail',
      },
      medium: {
        type: 'enum',
        enum_values: ['tv', 'podcast', 'radio', 'video', 'mixed'],
      },
      season_number: {
        type: 'integer',
      },
      episode_number: {
        type: 'integer',
      },
      duration: {
        type: 'number',
      },
      media_url: {
        type: 'url',
        label: 'Media URL',
      },
      mime_type: {
        type: 'string',
        label: 'MIME Type',
      },
    },
    display_hints: {
      icon: 'lucide:circle-play',
    },
    merge_policy: {
      fields: {
        body: 'keep_both_copies',
        notes: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    plural: 'Episodes',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '97903f5f14af249c012ce38d682dd090171f7564c2e9d4daca916d6f6ab61592',
  },
  {
    id: 'core.media.film',
    parent: 'core.media',
    label: 'Film',
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      body: {
        type: 'string',
      },
      author: {
        type: 'string',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      description: {
        type: 'string',
      },
      publisher: {
        type: 'string',
      },
      published_at: {
        type: 'datetime',
        label: 'Published',
      },
      image_url: {
        type: 'url',
        label: 'Image URL',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      progress: {
        type: 'status',
        status_values: [
          {
            value: 'planned',
            group: 'not_started',
          },
          {
            value: 'started',
            group: 'in_progress',
          },
          {
            value: 'finished',
            group: 'completed',
          },
          {
            value: 'abandoned',
            group: 'canceled',
          },
        ],
      },
      rating: {
        type: 'integer',
        minimum: 1,
        maximum: 5,
      },
      notes: {
        type: 'string',
      },
      thumbnail: {
        type: 'thumbnail',
      },
      duration: {
        type: 'number',
      },
      director: {
        type: 'string',
      },
      content_rating: {
        type: 'string',
      },
      media_url: {
        type: 'url',
        label: 'Media URL',
      },
      mime_type: {
        type: 'string',
        label: 'MIME Type',
      },
    },
    display_hints: {
      icon: 'lucide:film',
    },
    merge_policy: {
      fields: {
        body: 'keep_both_copies',
        notes: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    plural: 'Films',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: 'ed0dc964b336947847fcb07f3c016ab14ce8e0c8af89a85cf8b417ca33d643aa',
  },
  {
    id: 'core.media.game',
    parent: 'core.media',
    label: 'Game',
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      body: {
        type: 'string',
      },
      author: {
        type: 'string',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      description: {
        type: 'string',
      },
      publisher: {
        type: 'string',
      },
      published_at: {
        type: 'datetime',
        label: 'Published',
      },
      image_url: {
        type: 'url',
        label: 'Image URL',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      progress: {
        type: 'status',
        status_values: [
          {
            value: 'planned',
            group: 'not_started',
          },
          {
            value: 'started',
            group: 'in_progress',
          },
          {
            value: 'finished',
            group: 'completed',
          },
          {
            value: 'abandoned',
            group: 'canceled',
          },
        ],
      },
      rating: {
        type: 'integer',
        minimum: 1,
        maximum: 5,
      },
      notes: {
        type: 'string',
      },
      thumbnail: {
        type: 'thumbnail',
      },
      platforms: {
        type: 'array',
        items_type: 'string',
      },
      min_players: {
        type: 'integer',
        label: 'Minimum Players',
        minimum: 1,
      },
      max_players: {
        type: 'integer',
        label: 'Maximum Players',
        minimum: 1,
      },
    },
    display_hints: {
      icon: 'lucide:gamepad-2',
    },
    merge_policy: {
      fields: {
        body: 'keep_both_copies',
        notes: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    plural: 'Games',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: 'cb670646ab2a55e3f78706ba73fb141f7ced496e239607b66e34ead84f4132e8',
  },
  {
    id: 'core.media.series',
    parent: 'core.media',
    label: 'Series',
    roles: ['container'],
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      body: {
        type: 'string',
      },
      author: {
        type: 'string',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      description: {
        type: 'string',
      },
      publisher: {
        type: 'string',
      },
      published_at: {
        type: 'datetime',
        label: 'Published',
      },
      image_url: {
        type: 'url',
        label: 'Image URL',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      progress: {
        type: 'status',
        status_values: [
          {
            value: 'planned',
            group: 'not_started',
          },
          {
            value: 'started',
            group: 'in_progress',
          },
          {
            value: 'finished',
            group: 'completed',
          },
          {
            value: 'abandoned',
            group: 'canceled',
          },
        ],
      },
      rating: {
        type: 'integer',
        minimum: 1,
        maximum: 5,
      },
      notes: {
        type: 'string',
      },
      thumbnail: {
        type: 'thumbnail',
      },
      medium: {
        type: 'enum',
        enum_values: ['tv', 'podcast', 'radio', 'video', 'mixed'],
      },
      status: {
        type: 'enum',
        enum_values: ['ongoing', 'ended', 'canceled'],
      },
    },
    display_hints: {
      icon: 'lucide:tv',
    },
    merge_policy: {
      fields: {
        body: 'keep_both_copies',
        notes: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    plural: 'Series',
    own_roles: ['container'],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '89ec449a9509f23b893028dccadab2fada75a093165bc3512a284c1056f95a0c',
  },
  {
    id: 'core.media.song',
    parent: 'core.media',
    label: 'Song',
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      body: {
        type: 'string',
      },
      author: {
        type: 'string',
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      description: {
        type: 'string',
      },
      publisher: {
        type: 'string',
      },
      published_at: {
        type: 'datetime',
        label: 'Published',
      },
      image_url: {
        type: 'url',
        label: 'Image URL',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      progress: {
        type: 'status',
        status_values: [
          {
            value: 'planned',
            group: 'not_started',
          },
          {
            value: 'started',
            group: 'in_progress',
          },
          {
            value: 'finished',
            group: 'completed',
          },
          {
            value: 'abandoned',
            group: 'canceled',
          },
        ],
      },
      rating: {
        type: 'integer',
        minimum: 1,
        maximum: 5,
      },
      notes: {
        type: 'string',
      },
      thumbnail: {
        type: 'thumbnail',
      },
      duration: {
        type: 'number',
      },
      isrc: {
        type: 'string',
        label: 'ISRC',
      },
      album: {
        type: 'string',
      },
      track_number: {
        type: 'integer',
      },
      media_url: {
        type: 'url',
        label: 'Media URL',
      },
      mime_type: {
        type: 'string',
        label: 'MIME Type',
      },
    },
    display_hints: {
      icon: 'lucide:audio-lines',
    },
    merge_policy: {
      fields: {
        body: 'keep_both_copies',
        notes: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    plural: 'Songs',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: 'b00fbc8e6af8c45cb064e4697c30e0b330e7b7ca4a7ef7f4fb97857b6cbd663a',
  },
  {
    id: 'core.message',
    label: 'Message',
    version: 0,
    fields: {
      body: {
        type: 'string',
      },
      from: {
        type: 'string',
        required: true,
      },
      to: {
        type: 'array',
        items_type: 'string',
      },
    },
    display_hints: {
      body_field: 'body',
      icon: 'lucide:message-square',
    },
    merge_policy: {
      fields: {
        body: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    plural: 'Messages',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '1a14aa20aca9c6632c5ece779edae5778d2bcd7546db43f040b5c16f8ea11a5a',
  },
  {
    id: 'core.note',
    label: 'Note',
    version: 0,
    fields: {
      body: {
        type: 'string',
      },
      title: {
        type: 'string',
      },
      language: {
        type: 'string',
        format: 'bcp47',
      },
      notes: {
        type: 'string',
      },
    },
    display_hints: {
      title_field: 'title',
      body_field: 'body',
      icon: 'lucide:sticky-note',
    },
    merge_policy: {
      fields: {
        body: 'keep_both_copies',
        notes: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    plural: 'Notes',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '14def4d80eb6790bf5efc35ce324ea619809e8b68f900db10da13e2a79869cc6',
  },
  {
    id: 'core.table',
    label: 'Table',
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      description: {
        type: 'string',
      },
      columns: {
        type: 'object',
        required: true,
      },
    },
    display_hints: {
      title_field: 'title',
      body_field: 'description',
      icon: 'lucide:table',
    },
    merge_policy: {
      default: 'last_writer_wins',
    },
    plural: 'Tables',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: 'ef154fbe0ce706ddeeae3461bd8297e4eae4e673e315c2729d3f161f914a6e1c',
  },
  {
    id: 'core.task',
    label: 'Task',
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      description: {
        type: 'string',
      },
      body: {
        type: 'string',
      },
      due_at: {
        type: 'datetime',
        label: 'Due',
      },
      starts_at: {
        type: 'datetime',
        label: 'Starts',
      },
      timezone: {
        type: 'string',
        label: 'Time Zone',
      },
      completed_at: {
        type: 'datetime',
        label: 'Completed',
      },
      status: {
        type: 'status',
        status_values: [
          {
            value: 'not_started',
            group: 'not_started',
          },
          {
            value: 'in_progress',
            group: 'in_progress',
          },
          {
            value: 'completed',
            group: 'completed',
          },
          {
            value: 'canceled',
            group: 'canceled',
          },
        ],
      },
      priority: {
        type: 'enum',
        enum_values: ['low', 'medium', 'high', 'urgent'],
      },
      place: {
        type: 'string',
      },
      precision: {
        type: 'enum',
        enum_values: ['year', 'month', 'day', 'time'],
      },
      url: {
        type: 'url',
        label: 'URL',
      },
      assignees: {
        type: 'array',
        items_type: 'object',
        items_fields: {
          name: {
            type: 'string',
            description: "The assignee's name as the source gives it, such as a login",
          },
          email: {
            type: 'email',
            description: "The assignee's email address",
          },
        },
      },
      notes: {
        type: 'string',
      },
      recurrence: {
        type: 'array',
        items_type: 'string',
      },
    },
    display_hints: {
      title_field: 'title',
      body_field: 'body',
      icon: 'lucide:square-check-big',
    },
    merge_policy: {
      fields: {
        body: 'keep_both_copies',
        notes: 'keep_both_copies',
      },
      default: 'last_writer_wins',
    },
    plural: 'Tasks',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: true,
    revision: '50e40997eb98beca8e2d0a6e53e30bbc3689020ab670d2b01192003d61fc63bf',
  },
  {
    id: 'rss.entry',
    label: 'RSS Entry',
    version: 0,
    fields: {
      entry_id: {
        type: 'string',
        required: true,
      },
      feed_origin: {
        type: 'url',
        required: true,
      },
      feed_hash: {
        type: 'string',
        required: true,
      },
      rss_pictures: {
        type: 'object',
      },
    },
    parent: 'core.bookmark',
    display_hints: {
      title_field: 'title',
      body_field: 'body',
    },
    own_roles: [],
    provenance: {
      origin: 'plugin',
      plugin: {
        name: 'rss',
        version: '0.0.41',
      },
      created_by: {
        kind: 'key',
        id: '01a246ed-db98-7514-a359-d6df702bf4f4',
        name: 'Test instance admin',
      },
    },
    creatable: true,
    revision: '5d8603108a0121d6b60bf0b96522f7273a9d70c3a4e4512306dc53f0b2e8003a',
  },
  {
    id: 'rss.picture',
    label: 'RSS Picture',
    version: 0,
    fields: {
      source_url: {
        type: 'url',
        required: true,
      },
    },
    parent: 'core.file.image',
    own_roles: [],
    provenance: {
      origin: 'plugin',
      plugin: {
        name: 'rss',
        version: '0.0.41',
      },
      created_by: {
        kind: 'key',
        id: '01a246ed-db98-7514-a359-d6df702bf4f4',
        name: 'Test instance admin',
      },
    },
    creatable: true,
    revision: '8812d9cab9a13fa7ec586196d2d69554a02fb9d42e59da30d5de134a8a560359',
  },
  {
    id: 'system.connection',
    label: 'Connection',
    version: 0,
    fields: {
      kind: {
        type: 'enum',
        required: true,
        enum_values: ['app'],
      },
      client_id: {
        type: 'string',
      },
      name: {
        type: 'string',
      },
      scopes: {
        type: 'array',
        items_type: 'string',
      },
      status: {
        type: 'enum',
        required: true,
        enum_values: ['active', 'revoked'],
      },
      granted_at: {
        type: 'datetime',
        required: true,
      },
      last_used_at: {
        type: 'datetime',
      },
      revoked_at: {
        type: 'datetime',
      },
    },
    plural: 'Connections',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: false,
    revision: 'a1a702189bb78050aa888db3df8df0cb44a58eaf78ee49a65fb742d6566589a4',
  },
  {
    id: 'system.folder',
    label: 'Folder',
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      query: {
        type: 'object',
      },
      defaults: {
        type: 'object',
      },
      include: {
        type: 'array',
        items_type: 'string',
      },
      ignore: {
        type: 'array',
        items_type: 'string',
      },
      first_placement: {
        type: 'object',
      },
      removal_threshold: {
        type: 'object',
      },
      full_pass_interval_seconds: {
        type: 'integer',
      },
      addition_threshold: {
        type: 'object',
      },
      outside_query: {
        type: 'enum',
        enum_values: ['send', 'hold'],
      },
      revoked_at: {
        type: 'datetime',
      },
    },
    plural: 'Folders',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: false,
    revision: '2ef0c9d8677c65a061b0d2088a396f6c0b9163ef438a1f8e6fcaaf707908e9c0',
  },
  {
    id: 'system.view',
    label: 'View',
    version: 0,
    fields: {
      title: {
        type: 'string',
        required: true,
      },
      query: {
        type: 'object',
      },
      sort: {
        type: 'array',
        items_type: 'object',
      },
      group: {
        type: 'object',
      },
    },
    plural: 'Views',
    own_roles: [],
    provenance: {
      origin: 'platform',
      plugin: null,
      created_by: null,
    },
    creatable: false,
    revision: 'efd6dd364b1d1fc67cc240f9ab24c608c3dd1bfca50d79600bf4523263f5fe18',
  },
];
