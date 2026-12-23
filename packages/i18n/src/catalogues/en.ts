import { type PluralMessage, plural } from '../plural';

/**
 * The English catalogue. It is the reference: every other catalogue is typed against its
 * shape, so a missing or invented Arabic key fails the build rather than rendering a key
 * to a user.
 *
 * Phase 0.5 ships only what the skeleton itself renders — shell states and the error
 * vocabulary. Feature strings arrive with the features.
 */
export const en = {
  app: {
    name: 'Munaxa Docs',
    description: 'Enterprise document control',
  },
  state: {
    loading: 'Loading…',
    empty: 'Nothing here yet',
    emptyHint: 'Items you have access to will appear here.',
    error: 'Something went wrong',
    errorHint: 'The problem has been recorded. Try again, or contact your administrator.',
    retry: 'Try again',
    notFound: 'Page not found',
    notFoundHint: 'The page you asked for does not exist, or you do not have access to it.',
    offline: 'You are offline',
    // A rate limit is not a fault, and saying "something went wrong" about one is untrue: the
    // request was refused on purpose, it will succeed again shortly, and the reader can act on
    // that. The sentence that says how to act is `error.RATE_LIMITED`, which is the API's own.
    rateLimited: 'Too many requests',
  },
  auth: {
    signIn: 'Sign in',
    signOut: 'Sign out',
    sessionExpired: 'Your session has expired. Sign in again to continue.',
    forbidden: 'You do not have permission to do this.',
    forbiddenHint: 'Ask your administrator if you need this.',
    signInHeading: 'Sign in',
    signInSubheading: 'Use your work account to continue.',
    emailLabel: 'Email address',
    passwordLabel: 'Password',
    organisationLabel: 'Organisation',
    organisationHint: 'The short name of your organisation, as it appears in your address.',
    accessLogged: 'Access is logged to the audit trail.',
    signingIn: 'Signing in…',
    // One message for every reason, matching the API. Telling somebody which half of the pair
    // was wrong tells an attacker the same thing.
    signInRejected: 'Those credentials were not accepted.',
    signInUnavailable: 'Sign-in is unavailable right now. Try again in a moment.',
    /**
     * The service could not confirm a session — RC validation, D-18.
     *
     * Deliberately not `sessionExpired`: nobody knows the session is over, and telling somebody to
     * sign in again when the thing that is down is the thing they would sign in to sends them round
     * a loop by hand. It says they are still signed in because that is what the browser still holds.
     */
    serviceUnavailable: 'The service is unavailable right now',
    serviceUnavailableHint:
      'Your session could not be checked because the server did not answer. You are still signed in — try again in a moment.',
    sessionUnverified:
      'Your existing session could not be checked just now because the server did not answer. Try again in a moment, or sign in below.',
    /**
     * The second factor — Phase 14.
     *
     * `mfaRequired` is the one sign-in message that is *not* the uniform rejection above, and it is
     * not a leak: it is only ever shown after the password has been accepted, so it tells the
     * person nothing they could not learn by holding the account.
     */
    mfaRequired: 'Enter the code from your authenticator app to finish signing in.',
    mfaCodeLabel: 'Authentication code',
    mfaCodeHint: 'Six digits from your authenticator app, or one of your recovery codes.',
    mfaTitle: 'Two-step verification',
    /** Sign-in through Munaxa Identity (one Munaxa sign-in for every product). */
    signInWithMunaxa: 'Sign in with your Munaxa or company account',
    signInWithMunaxaHint: 'Your organisation signs you in with Munaxa, Microsoft or Google.',
    federatedSignInRequired:
      'Your organisation signs in with Munaxa. Use Sign in with Munaxa below.',
    signInWithPassword: 'Sign in with a Docs password instead',
    signInWithMunaxaButton: 'Sign in with Munaxa',
    signInWithMunaxaOneStep:
      'Munaxa asks for your email and password, then brings you back to Docs. Nothing to type here.',
    federationNotSetUp:
      'Sign in with Munaxa is not set up on this Docs yet. Use your Docs password.',
    federationContinue: 'Continue',
    /** A customer Munaxa Control made in the cloud (ADR-0027) signs in by naming its organisation. */
    signInToOtherOrganisation: 'Sign in to another organisation',
    federationNotOffered:
      'Your organisation has not set up this sign-in for that email address. Use your Docs password.',
    federationFailed: 'That sign-in could not be completed. Please try again.',
    /**
     * Neither "you are protected" nor "you are not" — Slice 26.
     *
     * `mfaNotEnrolledHint` tells somebody their account has no second factor. Saying it because the
     * status read failed is a false claim about their security posture, made on the one screen they
     * open to check it, and it hides the control that removes a factor they do have. The same line
     * `signatures.unavailable` draws, on a page where being wrong is worse.
     */
    mfaStatusUnavailable:
      'Your two-step verification settings could not be read just now. Reload to try again — nothing has changed.',
    mfaNotEnrolledHint:
      'Add an authenticator app so a stolen password is not enough to reach your documents.',
    mfaEnrolledHint: plural({
      one: 'An authenticator app is set up. You have {count} unused recovery code left.',
      other: 'An authenticator app is set up. You have {count} unused recovery codes left.',
    }),
    mfaStart: 'Set up an authenticator',
    mfaStartAgain: 'Start setting up again',
    mfaRemove: 'Remove the authenticator',
    mfaRemoved: 'The authenticator was removed, and every session was ended.',
    mfaSetUpTitle: 'Add this account to your authenticator',
    mfaSetUpHint:
      'Open the link below on the device with your authenticator app, or type the key into it by hand. Then enter the code it shows.',
    mfaOpenInApp: 'Open in an authenticator app',
    mfaConfirm: 'Confirm',
    mfaRecoveryTitle: 'Your recovery codes',
    mfaRecoveryWarning:
      'Save these now. Each works once, they are the only way in if you lose your authenticator, and they are never shown again.',
    mfaSessionsEnded:
      'Every session has been ended, including this one. Sign in again to continue.',
    mfaDone: 'Done',
  },
  nav: {
    main: 'Main',
    menu: 'Navigation',
    skipToContent: 'Skip to content',
    home: 'Home',
    account: 'Account',
    appearance: 'Appearance',
    lightMode: 'Light',
    darkMode: 'Dark',
    admin: 'Administration',
    documents: 'Documents',
    approvals: 'Approvals',
    search: 'Search',
    audit: 'Audit',
    delegations: 'Delegations',
    notifications: 'Notifications',
    recycleBin: 'Recycle bin',
    reports: 'Reports',
    /** The rail's own grouping — Phase 7. Ten destinations in one list said nothing about them. */
    breadcrumb: 'Breadcrumb',
    groupWork: 'Work',
    groupLibrary: 'Library',
    groupOversight: 'Oversight',
    groupSystem: 'System',
    /** The top bar — Docs v2. */
    collapseRail: 'Collapse navigation',
    expandRail: 'Expand navigation',
    globalSearch: 'Search the workspace',
    globalSearchPlaceholder: 'Search documents, numbers, people',
    /** The language switch names the language it switches *to*, in that language. */
    switchLanguage: 'العربية',
    switchLanguageLabel: 'Switch to Arabic',
  },
  /** The frame's reminders — the rail's approval count and retention card, Docs v2. */
  shell: {
    pendingApprovals: plural({
      one: '{count} approval waiting for you',
      other: '{count} approvals waiting for you',
    }),
    retentionTitle: 'Retention review',
    retentionDue: plural({
      one: '{count} document is due for its disposal review.',
      other: '{count} documents are due for their disposal review.',
    }),
    retentionOpen: 'Open schedule',
  },
  /**
   * Administration.
   *
   * Structured as shared vocabulary plus a short block per resource, rather than a self-contained
   * block per resource: "Code", "Name" and "Delete" mean the same thing on eighteen screens, and
   * eighteen copies is eighteen chances for one of them to be translated differently.
   */
  admin: {
    title: 'Administration',
    subtitle: 'How this organisation is configured.',
    /** The label on the section list inside Administration, for a screen reader. */
    sectionNav: 'Administration sections',
    sections: {
      organization: 'Organisation',
      people: 'People and access',
      classification: 'Classification',
      control: 'Control',
      places: 'Places',
      system: 'System',
    },
    actions: {
      create: 'Add',
      edit: 'Edit',
      save: 'Save',
      saving: 'Saving…',
      cancel: 'Cancel',
      delete: 'Delete',
      restore: 'Restore',
      move: 'Move',
      duplicate: 'Duplicate',
      rowActions: 'Actions',
      confirmDelete: 'Delete {name}?',
      // Soft delete, so the honest word is "removed", not "destroyed". Telling somebody their
      // data is gone when it is recoverable makes them act as though it is gone.
      confirmDeleteHint:
        'It is removed from the lists that use it and can be restored from the recycle bin.',
      confirmRestore: 'Restore {name}?',
      confirmRestoreHint: 'It becomes available again wherever it was used before.',
      deleteReason: 'Why are you deleting this?',
      deleteReasonPlaceholder: 'Superseded by drawing A-102, filed in error, …',
      deleteReasonHint:
        'Recorded in the audit trail and shown in the recycle bin. A reason is required.',
      createTitle: 'Add {name}',
      editTitle: 'Edit {name}',
    },
    /**
     * The data grid's own vocabulary.
     *
     * Passed in rather than left to the component's defaults: those defaults are English, and an
     * Arabic screen with an English "Search" placeholder is a screen that was never translated.
     */
    grid: {
      sortedAscending: 'Sorted, smallest first',
      sortedDescending: 'Sorted, largest first',
      notSorted: 'Not sorted',
      resizeColumn: 'Resize {name}',
      selectAll: 'Select all rows',
      selectRow: 'Select {name}',
      rowCount: plural({
        one: '{count} row',
        other: '{count} rows',
      }),
      pagination: 'Pages',
      previousPage: 'Previous',
      nextPage: 'Next',
      page: 'Page',
    },
    list: {
      search: 'Search',
      searchPlaceholder: 'Search by name or code',
      columns: 'Columns',
      empty: 'Nothing configured yet',
      emptyHint: 'Add the first one to get started.',
      emptySearch: 'Nothing matches that search',
      emptySearchHint: 'Try a shorter term, or clear the search.',
      show: 'Show',
      showLive: 'Current',
      showDeleted: 'Deleted',
      showAll: 'All',
      deletedBadge: 'Deleted',
      systemBadge: 'Built in',
      inactiveBadge: 'Inactive',
      count: 'Showing {count} of {total}',
      loading: 'Loading…',
      // Named for what the reader is looking at, not for the mechanism: nobody thinks of it as
      // "rows where deleted_at is not null".
      recycleBin: 'Recycle bin',
      filterAny: 'Any',
      filterAnyOf: '{name}: any',
      /** Why a row's delete action is unavailable, rather than an action that fails when used. */
      inUseByTypes: plural({
        one: 'Used by {count} document type. Change it first.',
        other: 'Used by {count} document types. Change those first.',
      }),
      inUseByChildren: plural({
        one: 'It has {count} item inside it.',
        other: 'It has {count} items inside it.',
      }),
      /**
       * Shown where a resource cannot exist until another one does — an entity needs a company, a
       * document type needs a numbering rule and a confidentiality level. Stated up front, rather
       * than as an empty picker in a form that cannot be submitted.
       */
      needsPrerequisite: 'Add at least one {name} before this.',
      /** The link beside that warning, which opens the add form for the missing record. */
      addPrerequisite: 'Add {name}',
    },
    fields: {
      code: 'Code',
      codeHint:
        'A short abbreviation that appears in document numbers, e.g. SOP for "Standard Operating Procedure" or QA for "Quality". Filled in from the name; change it if you like. English letters, digits and hyphens.',
      codeHintPlain:
        'A short abbreviation shown in lists and reports, e.g. CONF for "Confidential". Filled in from the name; change it if you like. English letters, digits and hyphens.',
      key: 'Key',
      keyHint:
        'The name the system uses for it internally, e.g. quality-procedures. Filled in from the name, so you can usually leave it. Small English letters, digits and hyphens; it cannot be changed later.',
      name: 'Name',
      description: 'Description',
      status: 'Status',
      /** The row's own state — deleted, inactive, system — where a lifecycle status sits beside it. */
      record: 'Record',
      createdAt: 'Created',
      updatedAt: 'Last changed',
      deletedAt: 'Deleted',
      parent: 'Parent',
      noParent: 'None — top level',
      company: 'Company',
      entity: 'Entity',
      branch: 'Branch',
      department: 'Department',
      legalName: 'Legal name',
      address: 'Address',
      active: 'Active',
      inactive: 'Inactive',
      yes: 'Yes',
      no: 'No',
    },
    companies: {
      title: 'Companies',
      description: 'The top of the organisation. Most tenants have one.',
      one: 'company',
      entityCount: 'Entities',
    },
    entities: {
      title: 'Entities',
      description: 'A legal or operating unit within a company. Owns branches and departments.',
      one: 'entity',
      companyFixed: 'The company cannot be changed after an entity is created.',
    },
    branches: {
      title: 'Branches',
      description:
        'A location. Its code appears in document numbers, but permission does not flow through it.',
      one: 'branch',
      entityFixed: 'The entity cannot be changed after a branch is created.',
    },
    departments: {
      title: 'Departments',
      description: 'The functional units permission is granted on. Departments may nest.',
      one: 'department',
      entityFixed: 'The entity cannot be changed after a department is created.',
      members: 'Members',
      children: 'Sub-departments',
      moveTitle: 'Move {name}',
      moveHint:
        'Everything under this department moves with it, and permissions granted on the old parent stop applying.',
      tooDeep: 'Departments may not nest more than ten levels deep.',
      parentIsSelf: 'A department cannot be its own parent.',
      parentIsDescendant: 'A department cannot move under one of its own sub-departments.',
      parentInAnotherEntity: 'A parent department must belong to the same entity.',
    },
    users: {
      title: 'Users',
      description: 'The people who can sign in, and what they may do.',
      one: 'user',
      email: 'Email address',
      displayName: 'Name',
      roles: 'Roles',
      departments: 'Departments',
      primaryDepartment: 'Primary',
      primaryDepartmentHint:
        'One department is primary. It decides routing and numbering defaults for what this person creates.',
      lastLogin: 'Last signed in',
      neverSignedIn: 'Never',
      mfa: 'Two-factor',
      setPassword: 'Set password',
      setPasswordFor: 'Set password for {name}',
      setPasswordHint:
        'The person’s existing sessions end, so they sign in again with the new password.',
      passwordSet: 'Password set',
      noPassword: 'No password set',
      activate: 'Activate',
      disable: 'Disable',
      statusInvited: 'Invited',
      statusActive: 'Active',
      statusDisabled: 'Disabled',
      cannotDisableSelf: 'You cannot disable your own account.',
      cannotDeleteSelf: 'You cannot delete your own account.',
    },
    roles: {
      title: 'Roles',
      description: 'Named bundles of permissions. Built-in roles can be edited but not removed.',
      one: 'role',
      permissions: 'Permissions',
      memberCount: 'People',
      systemHint:
        'This role is built in: its key and its existence are fixed, but its name and permissions are yours to change.',
      permissionsChanged:
        'Everyone holding this role is re-evaluated on their next request, not at their next sign-in.',
      grantAll: 'Grant all',
      revokeAll: 'Revoke all',
      cannotDeleteSystem: 'A built-in role cannot be removed.',
      inUseByMembers: plural({
        one: '{count} person holds this role. Remove it from them first.',
        other: '{count} people hold this role. Remove it from them first.',
      }),
    },
    permissions: {
      title: 'Permissions',
      description:
        'Every permission the product defines. A permission not listed here does not exist.',
      resource: 'Area',
      action: 'Action',
      grantedTo: 'Granted to',
      alwaysReaches:
        'Administrative permissions are never blocked by a folder that breaks inheritance.',
    },
    documentTypes: {
      title: 'Document types',
      description:
        'The policy pack for a document: which fields, which approval, which number, how long it is kept.',
      one: 'document type',
      numberingRule: 'Numbering rule',
      workflow: 'Approval workflow',
      noWorkflow: 'None — no approval required',
      retentionPolicy: 'Retention policy',
      noRetentionPolicy: 'None',
      defaultConfidentiality: 'Default confidentiality',
      revisionLabels: 'Revision labels',
      revisionNumeric: 'Numbers — 1, 2, 3',
      revisionAlphabetic: 'Letters — A, B, C',
      revisionMajorMinor: 'Major and minor — 1.0, 1.1',
      fields: 'Fields',
      fieldRequired: 'Required',
      fieldOrder: 'Order',
      fieldDefault: 'Default value',
      addField: 'Add field',
      changesAffectFutureOnly:
        'Changes apply to documents created afterwards. Documents that already exist keep the policy they were created under.',
    },
    templates: {
      title: 'Document templates',
      description:
        'The controlled starting point a new document is filed from: its type, its classification, and where it goes by default.',
      one: 'document template',
      documentType: 'Document type',
      documentTypeHint:
        'Decides numbering, approval and revision labelling. It cannot be changed on a document afterwards, which is why a template names it.',
      confidentiality: 'Confidentiality',
      confidentialityHint:
        'What documents from this template start as. Deliberately not inherited from the folder, so a confidential form stays confidential wherever it is filed.',
      category: 'Category',
      categoryHint: 'Optional. Business classification, independent of the folder.',
      defaultFolder: 'Default folder',
      defaultFolderHint:
        'Optional. Where documents from this template go unless the person filing one chooses otherwise.',
      body: 'Body',
      noBody: 'Defaults only',
      isActive: 'Available for use',
      isActiveHint:
        'Turning this off keeps the template and stops anybody starting a document from it.',
    },
    categories: {
      title: 'Categories',
      description: 'Business classification, independent of where a document is filed.',
      one: 'category',
    },
    metadataFields: {
      title: 'Fields',
      description: 'The tenant-defined fields document types are built from.',
      one: 'field',
      dataType: 'Type',
      options: 'Options',
      addOption: 'Add option',
      optionValue: 'Stored value',
      optionLabel: 'Shown as',
      searchable: 'Searchable',
      searchableHint: 'Indexed for search from the next revision onwards, never retroactively.',
      validation: 'Validation',
      minLength: 'Shortest',
      maxLength: 'Longest',
      minimum: 'Smallest',
      maximum: 'Largest',
      pattern: 'Must match',
      patternHint:
        'A regular expression. Checked when it is saved, so an invalid one is refused here.',
      typeFixed: 'The type cannot be changed once the field exists.',
      typeText: 'Text',
      typeLongText: 'Long text',
      typeNumber: 'Number',
      typeDate: 'Date',
      typeBoolean: 'Yes or no',
      typeSelect: 'One of a list',
      typeMultiSelect: 'Several of a list',
      typeUser: 'Person',
      typeDepartment: 'Department',
    },
    confidentiality: {
      title: 'Confidentiality levels',
      description:
        'Ordered sensitivity levels and their handling rules. A level can only restrict, never grant.',
      one: 'confidentiality level',
      rank: 'Rank',
      rankHint:
        'Higher is more sensitive. Each rank is used once, so “more sensitive than” always has an answer.',
      allowDownload: 'Downloading allowed',
      allowPrint: 'Printing allowed',
      watermark: 'Watermark previews',
      requireReason: 'Require a reason to open',
      requireReasonHint: 'The reason is recorded in the audit trail.',
      duplicateRank: 'Another level already uses that rank.',
    },
    retention: {
      title: 'Retention policies',
      description: 'How long a record is kept after an event, and what happens then.',
      one: 'retention policy',
      trigger: 'Counts from',
      triggerOnPublish: 'Publication',
      triggerOnSupersede: 'Being superseded',
      triggerOnArchive: 'Archiving',
      triggerOnDelete: 'Deletion',
      periodMonths: 'Months kept',
      disposition: 'Then',
      dispositionReview: 'Send for review',
      dispositionArchive: 'Archive',
      dispositionPurge: 'Purge permanently',
      dispositionRetainForever: 'Keep indefinitely',
      reviewRequired: 'A person must confirm first',
      reviewRequiredHint: 'Required before anything irreversible happens.',
    },
    numbering: {
      title: 'Numbering rules',
      description: 'How a document number is built. Issued once, never changed, never reused.',
      one: 'numbering rule',
      separator: 'Separator',
      separatorNone: 'None',
      /** The picker on each part after the first: what is written between it and the part before. */
      separatorBefore: 'Separator before this part',
      separatorSameAsRule: 'Same ({separator})',
      segments: 'Parts',
      addSegment: 'Add part',
      sample: 'Example',
      samplePending: 'Add a part to see an example.',
      resetScope: 'Counter restarts',
      resetScopeHint: 'The counter starts again whenever any of these changes.',
      reserveOnSubmit: 'Reserve the number when a document is submitted',
      reserveOnSubmitHint:
        'Reviewers get a stable reference during review, shown as pending until approval.',
      strictGapless: 'Unbroken series',
      strictGaplessHint:
        'The number is drawn only at approval, so the series has no gaps — and is unknown during review.',
      padding: 'Digits',
      yearDigits: 'Year digits',
      literalValue: 'Text',
      omitted: 'Left out when empty',
      omittedThisSample: 'Not in this example: {parts}',
      segmentLITERAL: 'Fixed text',
      segmentCOMPANY_CODE: 'Company code',
      segmentENTITY_CODE: 'Entity code',
      segmentBRANCH_CODE: 'Branch code',
      segmentDEPARTMENT_CODE: 'Department code',
      segmentDOCUMENT_TYPE_CODE: 'Document type code',
      segmentCATEGORY_CODE: 'Category code',
      segmentYEAR: 'Year',
      segmentMONTH: 'Month',
      segmentSEQUENCE: 'Counter',
      resetNEVER: 'Never',
      resetYEARLY: 'Each year',
      resetMONTHLY: 'Each month',
      resetPER_COMPANY: 'Per company',
      resetPER_ENTITY: 'Per entity',
      resetPER_BRANCH: 'Per branch',
      resetPER_DEPARTMENT: 'Per department',
      resetPER_DOCUMENT_TYPE: 'Per document type',
      resetPER_CATEGORY: 'Per category',
      paddingLocked:
        'The number of digits cannot change while this rule has a live series — one number would have two written forms. Create a new rule instead.',
      reservations: {
        action: 'Reserved numbers',
        title: 'Reserved numbers — {rule}',
        description:
          'Every value this rule has drawn, and what became of it. A voided value explains a gap in the series; it is kept forever and never re-issued.',
        holdBlock: 'Reserve a block',
        holdBlockDescription:
          'Sets a run of consecutive numbers aside for work done outside this system. The automatic path can never draw them.',
        count: 'How many',
        note: 'What the block is for',
        entityCode: 'Entity code',
        departmentCode: 'Department code',
        documentTypeCode: 'Document type code',
        held: plural({
          one: '{count} number reserved.',
          other: '{count} numbers reserved.',
        }),
        void: 'Void',
        voidWarning:
          '{value} will be voided. The value is kept forever and can never be issued to a document.',
        voidReason: 'Why it is no longer needed',
        stateFilter: 'State',
        allStates: 'All states',
        empty: 'Nothing drawn yet',
        emptyDescription: 'Values appear here as documents are submitted and approved.',
        state: {
          RESERVED: 'Pending',
          ASSIGNED: 'Assigned',
          VOIDED: 'Voided',
          HELD: 'Held',
          PURGED: 'Assigned (document purged)',
        },
        origin: {
          AUTOMATIC: 'Automatic',
          MANUAL: 'Manual',
          IMPORTED: 'Imported',
        },
      },
    },
    libraries: {
      title: 'Document libraries',
      description: 'Where documents live, and the tree permissions are granted on.',
      one: 'library',
      ownerScope: 'Belongs to',
      ownerScopeHint:
        'A library belongs to exactly one part of the organisation, and cannot be moved later.',
      ownerScopeTENANT: 'The whole organisation',
      ownerScopeCOMPANY: 'A company',
      ownerScopeENTITY: 'An entity',
      ownerScopeDEPARTMENT: 'A department',
      rootFolderName: 'Top folder name',
      folderCount: 'Folders',
      openFolders: 'Folders',
    },
    folders: {
      title: 'Folders',
      description: 'The hierarchy inside a library.',
      one: 'folder',
      inheritAcl: 'Inherit permissions from above',
      inheritAclHint:
        'Turning this off restricts the subtree. Administrators keep their access either way.',
      rootBadge: 'Top folder',
      rootImmutable: 'The top folder is created with the library and cannot be moved or removed.',
      nameTaken: 'A folder with that name already exists here.',
      tooDeep: 'Folders may not nest more than thirty-two levels deep.',
      cascadeHint: 'Everything inside it is removed too, and restoring brings all of it back.',
    },
    workflows: {
      title: 'Approval workflows',
      description: 'Who must agree before a document becomes official.',
      one: 'workflow',
      versions: 'Versions',
      versionNumber: 'Version {number}',
      stateDRAFT: 'Draft',
      statePUBLISHED: 'Published',
      stateDEPRECATED: 'Retired',
      publish: 'Publish',
      publishConfirm: 'Publish version {number}?',
      publishHint:
        'A published version can never be edited. Approvals already running keep the version they started under.',
      deprecate: 'Retire',
      deprecateHint: 'No new approvals use it. Approvals already running are untouched.',
      newDraft: 'New draft',
      newDraftFrom: 'New draft from version {number}',
      appliesTo: 'Applies to',
      appliesToAll: 'Every document type',
      stages: 'Stages',
      addStage: 'Add stage',
      stageName: 'Stage name',
      participants: 'Approvers',
      addParticipant: 'Add approver',
      completionRule: 'Completes when',
      completionALL: 'Everyone approves',
      completionANY: 'Anyone approves',
      completionQUORUM: 'A number of people approve',
      completionPERCENT: 'A percentage approve',
      threshold: 'How many',
      ordered: 'One after another',
      orderedHint: 'Otherwise everyone in the stage is asked at once.',
      condition: 'Only when',
      deadline: 'Deadline',
      deadlineDuration: 'Within',
      deadlineCalendar: 'Counting',
      calendarWORKING_DAYS: 'Working days',
      calendarCALENDAR_DAYS: 'Calendar days',
      reminders: 'Reminders',
      addReminder: 'Add reminder',
      reminderBefore: 'Before the deadline',
      onOverdue: 'If the deadline passes',
      overdueNOTIFY_ONLY: 'Notify only',
      overdueESCALATE: 'Escalate to somebody else',
      overdueAUTO_APPROVE: 'Approve automatically',
      overdueTERMINATE: 'End the approval',
      autoApproveWarning:
        'An approval nobody made is a control that is not there. Only use this for a stage that decides nothing, and every automatic approval is recorded as such.',
      nonControlling: 'This stage decides nothing',
      keepOriginal: 'Leave the original request open',
      maxEscalations: 'Escalate at most',
      onReject: 'If rejected',
      rejectTERMINATE: 'End the approval',
      rejectRETURN_TO_AUTHOR: 'Return to the author',
      onComplete: 'When every stage is done',
      assignNumber: 'Assign the document number',
      publishTiming: 'Publish',
      publishIMMEDIATELY: 'Immediately',
      publishON_EFFECTIVE_DATE: 'On the effective date',
      publishMANUALLY: 'When somebody publishes it',
      participantUSER: 'A named person',
      participantROLE: 'Everyone with a role',
      participantDEPARTMENT: 'A department',
      participantMANAGER_OF: 'Somebody’s manager',
      participantGROUP: 'An approval group',
      participantDOCUMENT_FIELD: 'The person in a field',
      participantOWNER: 'The document owner',
      pick: 'Choose…',
      notFound: '{value} (not found)',
      participantUserHint:
        'Naming a person means the workflow breaks when they leave. Prefer a role.',
      scopeTENANT: 'anywhere',
      scopeDOCUMENT_ENTITY: 'in the document’s entity',
      scopeDOCUMENT_DEPARTMENT: 'in the document’s department',
      managerOfAUTHOR: 'the author',
      managerOfOWNER: 'the owner',
      managerOfASSIGNEE: 'the assignee',
      managerOfPREVIOUS_APPROVER: 'the previous approver',
      publishedImmutable: 'A published version cannot be changed.',
      inUse: 'This workflow is in use and cannot be removed. Retire it instead.',
    },
    approvalGroups: {
      title: 'Approval groups',
      description: 'Named sets of people a workflow stage can address.',
      one: 'approval group',
      members: 'Members',
      memberCount: plural({
        one: '{count} person',
        other: '{count} people',
      }),
      notAPermission:
        'A group is a routing list, not a permission. Adding somebody makes them a candidate for a stage that names the group; it grants them nothing.',
      inUse: 'A workflow still routes to this group. Deactivate it instead of removing it.',
    },
    calendars: {
      title: 'Working calendars',
      description: 'The working week and holidays approval deadlines are counted against.',
      one: 'working calendar',
      weekend: 'Days not worked',
      entity: 'Applies to',
      wholeOrganisation: 'The whole organisation',
      isDefault: 'The default calendar',
      isDefaultHint:
        'Used by any entity without a calendar of its own. Exactly one calendar is the default.',
      holidays: 'Holidays',
      addHoliday: 'Add a holiday',
      holidayDate: 'Date',
      holidayName: 'Name',
      holidayCount: plural({
        one: '{count} holiday',
        other: '{count} holidays',
      }),
      timeZone: 'Counted in {zone}',
      preview: 'Preview a deadline',
      previewResult: '{duration} starting now is due {date}, stepping over {skipped} days.',
      day1: 'Monday',
      day2: 'Tuesday',
      day3: 'Wednesday',
      day4: 'Thursday',
      day5: 'Friday',
      day6: 'Saturday',
      day7: 'Sunday',
      lastDefault: 'Make another calendar the default before removing this one.',
    },
    /** Phase 12: tenant-editable notification wording, and the addresses mail stopped reaching. */
    /**
     * Phase 17 — the integration platform.
     *
     * The wording here does the work a form's validation cannot: a secret shown once has to *say*
     * it is shown once, and a key bound to a person has to say that it can reach what that person
     * can. Both are facts somebody discovers too late otherwise.
     */
    apiClients: {
      title: 'API clients',
      description:
        'Credentials for the systems that call this product. Each acts as a person and can reach exactly what they can.',
      subject: 'Acts as',
      subjectHint:
        'The key can read and change exactly what this person can, and nothing more. Removing their access removes the key’s.',
      scopes: 'Scopes',
      scopesHint:
        'A scope narrows what the key may do. It can never grant something the person above does not already hold.',
      prefix: 'Key',
      lastUsed: 'Last used',
      neverUsed: 'Never',
      createTitle: 'Create an API client',
      createHint: 'The key is shown once, when you save. It cannot be retrieved afterwards.',
      mintedTitle: 'Your API key',
      mintedHint: 'Copy it now. It is not stored and cannot be shown again.',
    },
    webhooks: {
      title: 'Webhooks',
      description:
        'Where this organisation’s events are sent. Each delivery is signed, retried, and recorded.',
      url: 'Endpoint',
      urlHint:
        'An https address. Your deployment only sends to hosts an operator has allowed, and refuses others when you save.',
      events: 'Events',
      eventsHint:
        'Leave blank to receive everything. Otherwise list families — document, workflow, retention — separated by commas.',
      allEvents: 'Everything',
      failures: 'Failures',
      state: 'State',
      enabled: 'Enabled',
      disabled: 'Disabled',
      reenableHint:
        'Turning it back on also clears the failure count, so a fixed receiver does not switch itself off again.',
      createTitle: 'Add an endpoint',
      createHint: 'The signing secret is shown once, when you save.',
      editTitle: 'Edit endpoint',
      mintedTitle: 'Your signing secret',
      mintedHint:
        'Your receiver verifies each delivery with this. Copy it now — it cannot be shown again.',
    },
    integration: {
      secretWarning:
        'This is the only time this value is shown. It is not stored and cannot be recovered.',
      secretDismiss: 'I have copied it',
    },
    companyEmail: {
      title: 'Company email',
      description: 'Choose which address Docs uses to send notification emails to your people.',
      sendFrom: 'Send notification emails from',
      fromMunaxa: 'Munaxa',
      fromMunaxaHint: '{address}, nothing to set up',
      fromOwn: 'Our own email server',
      fromOwnHint: 'Emails come from your company address',
      how: 'How Docs signs in to your server',
      smtp: 'Mail server (SMTP)',
      microsoft: 'Microsoft 365',
      google: 'Google',
      unavailable: 'Not available yet',
      host: 'Server',
      hostHint: 'For example smtp.yourcompany.com',
      port: 'Port',
      security: 'Security',
      securityStarttls: 'STARTTLS (port 587)',
      securityTls: 'TLS (port 465)',
      username: 'Username',
      password: 'Password',
      passwordSaved: 'Saved {date}. Hidden for safety. Type a new one only to replace it.',
      passwordUnreadable: 'The saved password can no longer be read. Type it again.',
      passwordHint:
        'For Gmail or Google Workspace, use an app password (needs 2-step sign-in turned on).',
      signInMicrosoft: 'Sign in with Microsoft',
      signInGoogle: 'Sign in with Google',
      connectedAs: 'Connected as {account}',
      notConnected: 'Not connected yet',
      oauthNote:
        'Docs sends through {provider} with the permission you approve. No password is stored in Munaxa.',
      disconnect: 'Disconnect',
      disconnectConfirm: 'Disconnect this mailbox?',
      disconnectConfirmHint:
        'Docs stops sending from it at once and emails come from Munaxa until you connect again.',
      disconnected: 'Disconnected. Emails come from Munaxa again.',
      connected: 'Connected as {account}. Press Save to start sending from it.',
      signInFailed: 'The sign-in did not finish',
      signingIn: 'Finishing the sign-in…',
      backToCompanyEmail: 'Back to Company email',
      senderName: 'Sender name',
      senderAddress: 'Sender email address',
      senderAddressFixed: 'The signed-in mailbox sends the email.',
      replyTo: 'Reply-to address (optional)',
      fallback: 'If your server fails, send from Munaxa instead',
      fallbackHint:
        'People still get their emails. They come from {address} with your sender name, and you see a warning here.',
      test: 'Send a test email',
      testTo: 'Send to',
      testSend: 'Send test email',
      testSending: 'Sending…',
      testOk: 'Sent. Check the inbox and the spam folder.',
      testFailed: 'The test email was not sent: {reason}',
      saved: 'Saved',
      saveHint: 'Docs checks the server before saving. Nothing is saved if it cannot sign in.',
      statusOk: 'Last sent from your server {date}.',
      statusFailing: plural({
        one: 'Your server failed {count} time, at {date}: {reason}',
        other: 'Your server failed {count} times in a row, last at {date}: {reason}',
      }),
      statusPaused: 'Paused until {date} after repeated failures.',
      statusFallback: 'Emails went out from Munaxa instead, last at {date}.',
      spamTitle: 'Stop emails landing in spam',
      spamSpf: "SPF: add your mail server to your domain's SPF record.",
      spamDkim: 'DKIM: turn on DKIM signing in your mail server.',
      spamDmarc: 'DMARC: publish a DMARC record for your domain.',
      spamSender:
        'Use a sender address your server is allowed to send as. With Microsoft 365 or Google, that is the signed-in mailbox.',
      notAvailable: 'Company email is not switched on for this Docs yet. Emails come from Munaxa.',
    },
    notificationTemplates: {
      title: 'Notification templates',
      description:
        'The wording of every notification this organisation sends, and the addresses mail can no longer reach.',
      editTitle: 'Edit template',
      subject: 'Subject',
      bodyText: 'Message',
      bodyHtml: 'HTML message',
      bodyHtmlHint:
        'Optional. Leave blank to send plain text only. The product wraps it in the branded layout.',
      placeholderHint:
        'Use {placeholders} exactly as the shipped wording does — a name this notification does not provide will be refused when you save.',
      reset: 'Reverted to the shipped wording',
      resetAction: 'Reset',
      shippedUnavailable: 'The shipped wording could not be loaded.',
      suppressions: 'Suppressed addresses',
      suppressionsHint:
        'Mail to these addresses was refused permanently and is no longer attempted. In-app notifications are unaffected.',
      noSuppressions: 'No address has been suppressed.',
      bounces: plural({
        one: '{count} refusal',
        other: '{count} refusals',
      }),
      releaseLabel: 'Resume mail to',
      releaseHint: 'Type the whole address. The list above shows masked ones deliberately.',
      release: 'Resume',
      released: 'Mail to that address will be attempted again',
    },
    settings: {
      searchIndex: 'Search index',
      searchIndexDescription:
        'Reprojects every document into the search index. Runs in the background and does not change any document; a rebuild is only needed after a restore or an index change.',
      rebuildSearchIndex: 'Rebuild the search index',
      searchRebuildRequested: 'A rebuild has been queued.',
      searchNeverRebuilt: 'This organisation has never rebuilt its index.',
      searchRebuildSummary: plural({
        one: '{count} document indexed, started {startedAt}.',
        other: '{count} documents indexed, started {startedAt}.',
      }),
      searchRebuildRunning: 'Running',
      searchRebuildCompleted: 'Completed',
      searchRebuildFailed: 'Failed',
      title: 'Settings',
      description: 'Locale, security and audit policy for this organisation.',
      names: {
        locale_default: {
          name: 'Default language',
          hint: 'The language used when a request states no preference, and for scheduled work that acts for nobody.',
        },
        locale_timezone: {
          name: 'Time zone',
          hint: 'The time zone dates are shown in, and the one retention and reporting boundaries are counted in.',
        },
        security_password_minimumLength: {
          name: 'Shortest password',
          hint: 'The shortest password accepted when one is set or changed.',
        },
        security_password_forbidIdentifiers: {
          name: "Refuse a password with the person's own name",
          hint: "Refuses a password that contains the account's own email address or name.",
        },
        security_session_idleTimeoutMinutes: {
          name: 'Sign out after inactivity (minutes)',
          hint: 'How long a session may sit unused before the person must sign in again.',
        },
        audit_readEventsAboveRank: {
          name: 'Record views from this confidentiality rank',
          hint: 'Documents at or above this confidentiality rank record an event each time they are viewed.',
        },
        retention_recycleBinDays: {
          name: 'Days in the recycle bin',
          hint: 'How long an unnumbered deleted document stays in the recycle bin before it may be removed for good.',
        },
        retention_blobGraceDays: {
          name: 'Days before unused files are removed',
          hint: 'How long a file no document uses stays in storage before it is deleted.',
        },
        delegation_requireApproval: {
          name: 'Delegations need approval',
          hint: "A delegation waits for the person's manager, or a delegation administrator, before it starts.",
        },
        delegation_allowChaining: {
          name: 'Allow passing a delegation on',
          hint: 'Someone covering under a delegation may pass that cover on, exactly one step further.',
        },
        delegation_maximumDays: {
          name: 'Longest delegation (days)',
          hint: 'The longest period an ordinary delegation may cover.',
        },
        delegation_emergencyMaximumHours: {
          name: 'Longest emergency delegation (hours)',
          hint: 'The longest period an emergency delegation may cover, declared without approval.',
        },
        documents_checkoutExpiryHours: {
          name: 'Check-out lasts (hours)',
          hint: 'How long a check-out lock lasts before it expires.',
        },
        notification_brand_name: {
          name: 'Name in emails',
          hint: 'The name shown at the top and bottom of notification emails.',
        },
        notification_brand_color: {
          name: 'Email header colour',
          hint: 'The header colour of notification emails, as #RRGGBB.',
        },
        notification_brand_logoUrl: {
          name: 'Logo in emails',
          hint: 'A full web address of the logo shown in notification emails, or blank for the name in text.',
        },
        notification_digestHour: {
          name: 'Hour the daily summary is sent',
          hint: 'The local hour a daily or weekly notification summary is delivered.',
        },
        notification_bounceThreshold: {
          name: 'Failed deliveries before an address is stopped',
          hint: 'How many permanent delivery failures stop emails to an address.',
        },
        notification_coalesceMinutes: {
          name: 'Minutes to collect bulk notifications',
          hint: 'How long notifications from one bulk action are collected before one summary is sent.',
        },
        bulk_maxObjects: {
          name: 'Most items in one bulk action',
          hint: 'The most documents or tasks one bulk action may include.',
        },
        bulk_synchronousLimit: {
          name: 'Bulk actions run at once up to',
          hint: 'Bulk actions larger than this are queued and run in the background.',
        },
        bulk_tenantConcurrency: {
          name: 'Bulk jobs running at once',
          hint: 'How many bulk jobs of this organisation may run at the same time.',
        },
        feature_bulkOperations: {
          name: 'Bulk actions',
          hint: 'Whether documents may be uploaded, edited, approved, restored or exported in bulk.',
        },
        feature_bulkApproval: {
          name: 'Bulk approval',
          hint: 'Whether approval tasks may be decided several at a time.',
        },
        feature_documentTemplates: {
          name: 'Document templates',
          hint: 'Whether documents may be created from controlled templates.',
        },
        feature_electronicSignatures: {
          name: 'Electronic signatures',
          hint: 'Whether a revision may be signed, and signatures checked.',
        },
        signature_requireReauthentication: {
          name: 'Ask for the password when signing',
          hint: "Whether signing asks for the signer's password again. Required by 21 CFR Part 11 §11.200.",
        },
        feature_apiClients: {
          name: 'API keys',
          hint: 'Whether other systems may connect with an API key.',
        },
        feature_webhooks: {
          name: 'Webhooks',
          hint: "Whether events are sent to this organisation's webhook addresses.",
        },
        feature_federation: {
          name: 'Company sign-in',
          hint: "Whether people may sign in through this organisation's own sign-in provider.",
        },
        feature_auditStreaming: {
          name: 'Audit trail to an outside system',
          hint: 'Whether the audit trail may be read or pushed to an outside collector.',
        },
        webhook_maxAttempts: {
          name: 'Webhook retries',
          hint: 'How many times an undelivered webhook is retried before it is set aside.',
        },
        webhook_timeoutSeconds: {
          name: 'Webhook wait (seconds)',
          hint: 'How long an address has to answer a delivery before the attempt fails.',
        },
        audit_streamPageSize: {
          name: 'Audit events per page',
          hint: 'How many audit events one page of the outside feed carries.',
        },
      },
      value: 'Value',
      defaultValue: 'Default',
      overridden: 'Changed from the default',
      usingDefault: 'Using the default',
      reset: 'Use the default',
      groupLocale: 'Language and time',
      groupSecurity: 'Security',
      groupAudit: 'Audit',
      groupRetention: 'Keeping and removing',
      groupDelegation: 'Delegations',
      groupDocuments: 'Documents',
      groupNotification: 'Notifications',
      groupBulk: 'Bulk actions',
      groupFeature: 'Features switched on',
      groupSignature: 'Signatures',
      groupWebhook: 'Webhooks',
      fellBack:
        'These settings could not be read and are using their defaults: {keys}. Save them again to fix it.',
      unrecognised: 'These stored settings are no longer used by the product: {keys}.',
    },
  },
  /**
   * Approvals.
   *
   * The vocabulary an approver reads, which is deliberately not the engine's. `UNDER_REVIEW`,
   * `SUPERSEDED` and `QUORUM` are a state machine's words; "In review", "No longer needed" and "A
   * number of people approve" are a person's, and the screens render the second set.
   */
  approvals: {
    reopen: 'Reopen',
    reopenWithFile: 'Reopen with a new file',
    reopenTitle: 'Reopen this document',
    reopenDescription:
      'It goes back to draft so you can make the changes and send it for approval again. Add a new file if the content changed; leave it empty if only the details need correcting.',
    reopenFilePrompt: 'Drop the corrected file here (optional)',
    reopenChangeNote: 'What you changed',
    reopenDone: 'Reopened. Make your changes, then send it for approval again.',
    changesRequestedNotice:
      'An approver asked for changes. Reopen it to make them, then send it again.',
    rejectedNotice: 'This was rejected. Reopen it if you want to correct it and send it again.',
    theyWrote: 'What they wrote: {comment}',
    title: 'Approvals',
    description: 'What needs your decision, and what you have already decided.',
    inbox: 'Awaiting you',
    decided: 'Decided',
    board: {
      waiting: 'Waiting for your decision',
      waitingHint: 'Including anything you are covering for',
      overdueHint: 'Past the deadline the workflow set',
      dueSoon: 'Due this week',
      dueSoonHint: 'Deadline in the next 7 days',
      covering: 'For someone you cover',
      coveringHint: 'Asked of a person you stand in for',
    },
    empty: 'Nothing is waiting for your decision.',
    emptyDecided: 'You have not decided anything yet.',
    overdue: 'Overdue',
    due: 'Due {date}',
    noDeadline: 'No deadline',
    stage: 'Stage',
    approve: 'Approve',
    reject: 'Reject',
    requestChanges: 'Request changes',
    comment: 'Comment',
    commentRequired: 'Say what needs to change.',
    commentRequiredReject: 'Say why it is rejected.',
    commentOptional: 'Add a note (optional)',
    submit: 'Submit for approval',
    submitHint: 'The document is frozen while it is being approved.',
    submitComment: 'Anything the approvers should know (optional)',
    withdraw: 'Withdraw',
    withdrawHint: 'Only while nobody has decided.',
    withdrawReason: 'Why (optional)',
    addComment: 'Add a comment',
    noApprovalNeeded: 'This kind of document does not go through approval.',
    notSubmitted: 'This document has not been submitted for approval.',
    current: 'In progress',
    history: 'Earlier attempts',
    version: 'Workflow {name}, version {number}',
    startedBy: 'Submitted {date}',
    endedAt: 'Ended {date}',
    approvalsOf: '{given} of {required} approvals',
    waitingOn: 'Waiting on {names}',
    resolvedBy: 'Asked because: {reason}',
    reason: {
      USER: 'you are named in the workflow',
      ROLE: 'your role {name}',
      DEPARTMENT: 'your department',
      DEPARTMENT_MANAGERS: 'you manage the department',
      MANAGER_OF: 'you are the manager',
      GROUP: 'approval group {name}',
      DOCUMENT_FIELD: 'you are named in the document',
      OWNER: 'you own the document',
      UNKNOWN: 'the workflow',
    },
    decidedBy: '{name} · {date}',
    onBehalfOf: 'on behalf of {name}',
    autoDecided: 'Approved automatically when the deadline passed',
    notYourTurn: 'An earlier approver has still to decide.',
    paused: 'Held',
    pausedReason: 'Held: {reason}',
    pauseLEGAL_HOLD: 'legal hold',
    pauseTENANT_SUSPENDED: 'organisation suspended',
    pauseADMINISTRATIVE: 'administrative',
    resume: 'Release the hold',
    numberPending: 'Approved without a document number: this workflow does not assign one.',
    stageStatusPENDING: 'Not started',
    stageStatusACTIVE: 'In progress',
    stageStatusCOMPLETED: 'Done',
    stageStatusSKIPPED: 'Did not apply',
    stageStatusCANCELLED: 'Not reached',
    taskStatePENDING: 'Awaiting',
    taskStateDECIDED: 'Decided',
    taskStateWITHDRAWN: 'Withdrawn',
    taskStateSUPERSEDED: 'No longer needed',
    decisionAPPROVED: 'Approved',
    decisionREJECTED: 'Rejected',
    decisionCHANGES_REQUESTED: 'Changes requested',
    instanceRUNNING: 'In progress',
    instancePAUSED: 'Held',
    instanceCOMPLETED: 'Approved',
    instanceREJECTED: 'Rejected',
    instanceCANCELLED: 'Ended',
  },
  /**
   * The document library.
   *
   * Grouped the way the screens are: navigation, the list, the upload flow, a document's own fields
   * and its two status vocabularies. The status names are the lifecycle's, spelled out for people —
   * `UNDER_REVIEW` is a state machine's word and "In review" is a person's.
   */
  documents: {
    desk: {
      whereItIs: 'Where it is',
      sent: 'Sent for approval',
      you: 'you',
      yourDecision: 'Your decision',
      life: 'Life of this document',
      earlier: plural({
        one: '{count} earlier revision on the Revisions tab',
        other: '{count} earlier revisions on the Revisions tab',
      }),
      facts: 'About this document',
    },
    title: 'Documents',
    description: 'Everything filed in this organisation, and where it sits.',
    /**
     * What the folder on screen actually holds.
     *
     * Two counts rather than one sentence, because they answer two different questions — "is there
     * anything here" and "does this go deeper" — and a reader deciding whether to open the tree is
     * asking the second. Both are the server's own figures: the document total is the list's
     * `meta.total`, and the folder count is `Folder.childCount`, so neither is this screen counting
     * rows it happens to have been handed.
     */
    count: {
      documents: plural({
        one: '{count} document',
        other: '{count} documents',
      }),
      folders: plural({
        one: '{count} folder',
        other: '{count} folders',
      }),
    },
    nav: {
      label: 'Libraries and folders',
      libraries: 'Libraries',
      views: 'Views',
      favorites: 'Favourites',
      recent: 'Recently opened',
      /** The right-click menu on a library or folder in the rail, like a file explorer's. */
      menu: {
        label: 'Folder actions',
        open: 'Open',
        newFolder: 'New folder',
        newFolderIn: 'New folder in {name}',
        properties: 'Properties',
        propertiesTitle: '{name} properties',
        location: 'Location',
        subfolders: 'Subfolders',
        addDocument: 'Add document',
        permissions: 'Permissions',
        documentLabel: 'Document actions',
      },
      noLibraries:
        'There are no libraries you can open yet. An administrator sets them up and gives access.',
      /**
       * What the rail is holding, against what the library has — Slice 7.
       *
       * `/documents` fetches folders one page at a time, at the API's maximum of a hundred, and a
       * library with more than that showed a hundred of them and claimed nothing. Both numbers are
       * named because only one of them is a fact about the screen: `shown` is what the reader can
       * see and reach, `count` is what exists.
       *
       * Counted on the total rather than on the remainder, because the noun is "folders in this
       * library" — which is what the sentence is about, and what the Arabic forms agree with.
       */
      foldersTruncated: plural({
        one: 'Showing {shown} of {count} folder',
        other: 'Showing {shown} of {count} folders',
      }),
    },
    list: {
      searchPlaceholder: 'Search titles, numbers and descriptions',
      empty: 'No documents here yet',
      emptyHint: 'Documents you may see in this folder will show here.',
      emptyHintUpload: 'Choose Upload document to add the first one.',
      includeSubfolders: 'Include subfolders',
      /** Beside the Published badge while a new revision is on its way — 19 Dec 2026. */
      changeInProgress: 'New version: {state}',
    },
    /** The library's docked detail panel — Docs v2. */
    glance: {
      label: 'Document details',
      empty: 'Select a document to see its details.',
      revision: 'Revision {revision}',
      progress: 'Approval progress',
      notSubmitted: 'Not submitted for approval yet.',
      noApproval: 'Published without an approval workflow.',
      unavailable: 'The approval record could not be loaded.',
      details: 'Details',
      activity: 'Recent activity',
      noActivity: 'No recorded activity yet.',
      open: 'Open document',
      stageApprovedBy: 'Approved by {name} · {date}',
      stageDone: 'Completed · {date}',
      stageWaitingDue: 'Waiting for a decision · due {date}',
      stageWaiting: 'Waiting for a decision',
      stagePending: 'Not started',
      stageSkipped: 'Skipped',
      stageCancelled: 'Did not run',
      stageRejectedBy: 'Rejected by {name}',
      stageChangesBy: 'Changes requested by {name}',
      field: {
        type: 'Document type',
        owner: 'Owner',
        confidentiality: 'Confidentiality',
        category: 'Category',
        folder: 'Folder',
        file: 'File',
        updated: 'Last changed',
      },
    },
    /** The library's filter chips — Docs v2. Each names its field, then what it is set to. */
    filter: {
      label: 'Filters',
      chip: '{name} · {value}',
      status: 'Status',
      type: 'Type',
      confidentiality: 'Confidentiality',
      owner: 'Owner',
      all: 'All',
      anyone: 'Anyone',
      me: 'Me',
    },
    column: {
      title: 'Title',
      number: 'Number',
      status: 'Status',
      type: 'Type',
      confidentiality: 'Confidentiality',
      size: 'Size',
      unknownFormat: 'File',
    },
    /** The record page's sections — Docs v2. */
    tab: {
      label: 'Record sections',
      overview: 'Overview',
      approvals: 'Approvals',
      revisions: 'Revisions',
      history: 'History',
    },
    section: {
      properties: 'Properties',
      metadata: 'Details',
      file: 'File',
    },
    field: {
      library: 'Library',
      title: 'Title',
      description: 'Description',
      documentType: 'Document type',
      category: 'Category',
      confidentiality: 'Confidentiality',
      confidentialityHint: 'Leave blank to use the document type’s default.',
      confidentialityRaiseOnly: 'A document’s confidentiality can be raised here, never lowered.',
      folder: 'Folder',
      number: 'Document number',
      revision: 'Revision',
    },
    file: {
      none: 'This document has no content yet.',
      name: 'File name',
      format: 'Format',
      size: 'Size',
      scan: 'Malware check',
      checksum: 'SHA-256',
    },
    actions: {
      upload: 'Upload document',
      edit: 'Edit properties',
      move: 'Move',
      download: 'Download',
      favorite: 'Add to favourites',
      unfavorite: 'Remove from favourites',
      scan: 'Scan documents',
      backToFolder: 'Back to the folder',
      /** The record page's overflow trigger — Phase 7. */
      more: 'More actions',
      notReachable: 'This file has not cleared the malware check.',
      assignNumber: 'Assign a number',
      permissions: 'Permissions',
      archive: 'Archive',
      reinstate: 'Reinstate',
    },
    number: {
      pending: 'Pending',
      /** Under the title in the library, where a blank line would read as a missing value. */
      none: 'Not numbered yet',
    },
    assignNumber: {
      warning:
        'A document number is issued once and never changes — not after deletion, not ever. It must match the shape this document’s numbering rule produces.',
      hint: 'For example HR-POL-2026-000154, exactly as the rule renders it.',
    },
    move: {
      warning:
        'Moving a document changes the folder its permissions are inherited from, so it can change who is able to see it.',
    },
    archive: {
      warning:
        'Archiving retires this document from active use. It stays readable, searchable and downloadable, and it can be reinstated. Nothing is deleted.',
      reason: 'Why is it being archived?',
      reasonHint: 'Recorded in the audit trail. For example: superseded by QA-POL-2026-000012.',
    },
    reinstate: {
      warning:
        'Reinstating returns this document to active use as the published record. If its effective window has closed, publish a new revision instead.',
      reasonHint: 'Recorded in the audit trail. For example: withdrawn in error.',
    },
    upload: {
      /** Phase 7.1 — the upload dialogue's sections, so eleven controls read as three groups. */
      sectionFiles: 'Files',
      sectionFilesHint: 'Each file becomes its own document in this folder.',
      sectionClassification: 'Classification',
      sectionClassificationHint: 'How this document is filed, numbered and who may see it.',
      sectionDetails: 'Details',

      remove: 'Remove {name}',
      title: 'Add documents',
      scanTitle: 'Scan documents',
      into: 'Into {folder}',
      prompt: 'Drag files here, or choose them',
      scanPrompt: 'Drop scanned pages here, or choose them',
      browse: 'Choose files',
      hint: 'PDF, Word, Excel, PowerPoint, images, DWG, ZIP and text.',
      fileCount: plural({
        one: 'File {count} document',
        other: 'File {count} documents',
      }),
      fileAnyway: 'File it anyway',
      duplicateWarning: plural({
        one: 'This exact file is already filed {count} time in this organisation:',
        other: 'This exact file is already filed {count} times in this organisation:',
      }),
      blockedByDuplicates: 'Confirm the duplicates above before filing.',
      unscanned:
        'Some of these files have not cleared the malware check yet and cannot be filed until they do.',
      /** A stored copy kept while the scanner was unavailable — 19 Dec 2026 (M-7). */
      unchecked:
        'Some of these files could not be checked for malware because the scanner was unavailable. Remove them and upload them again in a few minutes.',
      rejected: {
        type: 'That file type is not accepted.',
        empty: 'That file is empty.',
      },
      phase: {
        reading: 'Reading',
        requesting: 'Preparing',
        transferring: 'Uploading',
        completing: 'Finishing',
        stored: 'Uploaded',
        alreadyStored: 'Already stored',
        failed: 'Failed',
      },
    },
    recent: {
      empty: 'Nothing opened yet',
      emptyHint: 'Documents you open will appear here, most recent first.',
    },
    origin: {
      UPLOAD: 'Uploaded',
      SCAN: 'Scanned',
    },
    scanStatus: {
      PENDING: 'Being checked',
      CLEAN: 'Clean',
      INFECTED: 'Infected',
      FAILED: 'Check failed',
      SKIPPED: 'Not checked',
    },
    scan: {
      PENDING: 'This file is still being checked for malware, so it cannot be opened yet.',
      INFECTED: 'This file did not pass the malware check and cannot be opened.',
      FAILED: 'The malware check on this file did not complete, so it cannot be opened.',
      SKIPPED: 'No malware scanner is configured, so this file cannot be opened.',
      CLEAN: 'This file has passed the malware check.',
    },
    status: {
      DRAFT: 'Draft',
      SUBMITTED: 'Submitted',
      UNDER_REVIEW: 'In review',
      CHANGES_REQUESTED: 'Changes requested',
      REJECTED: 'Rejected',
      APPROVED: 'Approved',
      PUBLISHED: 'Published',
      CHECKED_OUT: 'Checked out',
      SUPERSEDED: 'Superseded',
      ARCHIVED: 'Archived',
      EXPIRED: 'Expired',
      DELETED: 'Deleted',
      PURGED: 'Purged',
    },
    revision: {
      draftBadge: '{label} in progress',
    },
  },
  revisions: {
    title: 'Revisions',
    actions: {
      checkOut: 'Check out',
      checkIn: 'Check in',
      cancelCheckOut: 'Cancel check-out',
      forceCheckIn: 'Force check-in',
      publish: 'Publish',
      restore: 'Restore',
    },
    lock: {
      heldByYou: 'You have this document checked out until {until}.',
      heldByOther: 'Checked out by {name} until {until}.',
      expired: 'The check-out held by {name} has expired; checking out will take it over.',
      /** The library row's badge — 26 Nov 2026. Short, because it sits beside the title. */
      badgeYou: 'Checked out by you',
      badgeOther: 'Checked out by {name}',
      badgeSomeone: 'Checked out',
      badgeInApproval: 'In approval',
      checkInRow: 'Check in {title}',
    },
    status: {
      DRAFT: 'Draft',
      IN_APPROVAL: 'In approval',
      PUBLISHED: 'Published',
      SUPERSEDED: 'Superseded',
      DISCARDED: 'Discarded',
    },
    restoredFrom: 'Restored from {label}',
    createdLine: 'By {name} on {date}',
    publishedLine: 'Published {date}',
    effectiveLine: 'Effective {from} – {to}',
    /** No end date: "– —" read as a missing word (19 Dec 2026). */
    effectiveFromLine: 'Effective from {from}',
    checkIn: {
      description:
        'The new content becomes the next revision, in draft. The published revision stays effective until the new one is approved and published.',
      prompt: 'Drop the new file here',
      descriptionNamed:
        'Choose your updated “{name}”. It must keep the same name. It goes for approval as soon as you check it in, and the published revision stays effective until the new one is approved.',
      wrongName: 'This is “{chosen}”. Choose the updated file named “{expected}”.',
      fileMissing: 'Upload the new file first.',
      stored: '{name} is uploaded and ready to check in.',
      changeNote: 'What changed',
      keepCheckedOut: 'Keep checked out',
      keepCheckedOutHint:
        'Records this file as your working draft and keeps your lock. A later check-in replaces it; cancelling discards it.',
    },
    publish: {
      description:
        'The approved revision becomes the effective one, and the previous published revision is superseded — in the same step.',
      effectiveFrom: 'Effective from',
      effectiveFromHint: 'Today if left empty. Publication itself takes effect immediately.',
      effectiveTo: 'Effective until',
    },
    force: {
      description:
        'Releases the check-out held by {name}. Their uploaded draft is preserved unless you discard it.',
      note: 'Reason',
      discardDraft: 'Discard their working draft',
      discardDraftHint:
        'The draft revision is marked discarded and the document returns to Published.',
    },
    restore: {
      description:
        'Creates a new revision carrying the content of {label}. Nothing is rewound: the new revision goes through approval like any other change.',
      changeNote: 'What changed (optional)',
    },
    compare: {
      title: 'Compare revisions',
      from: 'From',
      to: 'To',
      run: 'Compare',
      identical: 'The content is identical.',
      changed: 'The content changed ({delta} bytes difference).',
      filenameChanged: 'filename changed',
      mimeChanged: 'format changed',
      metadataUnchanged: 'No metadata changes between the published snapshots.',
      metadataUnavailable:
        'Metadata comparison needs both revisions to be published; a draft has no approved snapshot yet.',
      textUnavailable: 'Text comparison is not available for these revisions.',
      textPending: 'Text comparison is queued: a revision is still being rendered for preview.',
      textIdentical: 'The extracted text is identical.',
      textFromOcr:
        'At least one side was read by OCR; the comparison reflects the engine’s reading, not the file’s own words.',
      textTruncated:
        'The documents are long; the comparison stops at the first thousand paragraphs.',
      pagesHint: 'Open each revision’s preview to compare the rendered pages side by side.',
      failed: 'The comparison could not be run.',
    },
  },
  preview: {
    title: 'Preview',
    rendering: 'Preparing the preview…',
    stillRendering: 'The preview is taking longer than usual.',
    checkAgain: 'Check again',
    unsupported: 'This format cannot be previewed.',
    failed: 'The preview could not be produced.',
    downloadInstead: 'You can download the file instead.',
    searchPlaceholder: 'Search in document',
    matches: plural({
      one: '{count} match',
      other: '{count} matches',
    }),
    nextMatch: 'Next match',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    rotate: 'Rotate',
    previousPage: 'Previous page',
    nextPage: 'Next page',
    pageOf: '{current} / {total}',
    pageLabel: 'Page {page}',
    print: 'Print',
    printUnavailable: 'There is nothing printable for this document.',
    approvedCopy: 'Download approved copy',
    approvedCopyUnavailable: 'There is no approved copy of this document to download.',
    numberFields: {
      open: 'Document number fields',
      title: 'Document number fields',
      description:
        'Put these fields anywhere in your Word, Excel, PowerPoint file or drawing: a footer, a header or your own title block. When the document is approved, Docs fills them in on the approved copy.',
      copy: 'Copy',
      copyField: 'Copy {value}',
      copied: 'Copied {value}',
      copyFailed: 'Could not copy. Select the field and copy it by hand.',
      close: 'Close',
      readyTitle: 'A ready footer line',
      noFields:
        'A file with none of these fields gets the standard Munaxa Docs footer instead, so every approved copy carries its number.',
      field: {
        DocNo: {
          name: 'Document number and revision',
          example: 'For example QMS-HR-F-2026-0042-R2',
        },
        Number: { name: 'Document number', example: 'For example QMS-HR-F-2026-0042' },
        Revision: { name: 'Revision', example: 'For example R2 (the first issue is R0)' },
        ApprovedDate: { name: 'Approval date', example: 'For example 18/12/2026' },
        Title: { name: 'Document title', example: 'The title the document has in Docs' },
      },
    },
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    lowConfidenceOcr:
      'This text was read by OCR at {confidence}% confidence; treat it as an aid, not the document’s own words.',
  },
  search: {
    title: 'Search',
    placeholder: 'Search by number, title, content or people…',
    syntaxHint: 'Try number:QMS-*, status:PUBLISHED, approver:me or updated:>2026-01-01',
    submit: 'Search',
    resultsCount: '{count} of {total} results',
    empty: 'Nothing matches that search',
    emptyHint: 'Try a shorter term, check the spelling, or clear a filter.',
    promptTitle: 'Find any document',
    promptHint: 'Search numbers, titles, metadata and the words inside your documents.',
    loadMore: 'Load more',
    sort: 'Sort',
    sortRelevance: 'Relevance',
    sortRecent: 'Most recent',
    sortNumber: 'Document number',
    sortTitle: 'Title',
    filters: 'Filters',
    clearFilters: 'Clear filters',
    facetStatus: 'Status',
    facetType: 'Type',
    facetCategory: 'Category',
    facetDepartment: 'Department',
    facetEntity: 'Entity',
    facetYear: 'Year',
    contentPending: 'Content indexing pending',
    contentUnavailable: 'Findable by details only — no text extracted',
    ocrMatch: 'Text read by OCR',
    lowConfidence: 'Low-confidence OCR read',
    unrestricted:
      'Showing every document in the organisation. This search is recorded in the audit trail.',
    savedTitle: 'Saved searches',
    savedEmpty: 'No saved searches yet',
    savedEmptyHint: 'Run a search, then save it to keep it a click away.',
    save: 'Save search',
    saveDialogTitle: 'Save this search',
    saveName: 'Name',
    saveConfirm: 'Save',
    saveCancel: 'Cancel',
    savedCreated: 'Search saved',
    savedDeleted: 'Saved search removed',
    deleteSaved: 'Remove',
    runSaved: 'Run',
    recentTitle: 'Recent searches',
    recentEmpty: 'No recent searches',
  },
  /**
   * Audit and compliance.
   *
   * The action codes themselves are deliberately absent: `DOCUMENT_APPROVED` is the audit
   * catalogue's own vocabulary (13 §2), it is what an evidence export contains and what a
   * compliance report groups on, and translating it would give one event two names.
   */
  audit: {
    title: 'Audit trail',
    subtitle:
      'Every recorded event, hash-chained and append-only. Filter, then export the evidence.',
    timelineTitle: 'History',
    timelineHint: 'Everything recorded about this document, newest first.',
    empty: 'Nothing has been recorded yet',
    promptTitle: 'Ask the trail a question',
    promptHint: 'Choose an action, a person, an outcome or a date range to begin.',
    resultsCount: '{count} of {total} events',
    showingRecent: 'Showing the {count} most recent of {total} events',
    sequence: 'Sequence {sequence}',
    digest: 'Digest {digest}… (v{version})',
    outcome: {
      success: 'Succeeded',
      denied: 'Denied',
      failed: 'Failed',
    },
    filter: {
      action: 'Action',
      anyAction: 'Any action',
      outcome: 'Outcome',
      anyOutcome: 'Any outcome',
      actor: 'Person',
      correlation: 'Request id',
      from: 'From',
      to: 'To',
      apply: 'Apply',
    },
    export: {
      title: 'Evidence exports',
      hint: 'A signed bundle of the events above, written to storage and downloaded by link.',
      request: 'Export this range',
      requesting: 'Requesting…',
      requested: 'The export was requested. It will appear below when it is ready.',
      failed: 'The export could not be requested.',
      none: 'No exports yet',
      download: 'Download',
      events: plural({
        one: '{count} event',
        other: '{count} events',
      }),
      chainBroken: 'Chain broken in this range',
      state: {
        requested: 'Requested',
        running: 'Producing',
        completed: 'Ready',
        failed: 'Failed',
      },
    },
  },
  delegations: {
    title: 'Delegations',
    subtitle:
      'Who is covering for whom, and until when. A delegation lets somebody decide your approvals; the task stays yours, and both names are recorded.',
    request: 'Request a delegation',
    requestHint:
      'Your manager agrees to it before it takes effect. Until then nobody can act on your approvals.',
    declareEmergency: 'Declare an emergency delegation',
    emergencyHint:
      'Takes effect immediately, without anybody agreeing to it. It is much shorter, it is marked as an emergency, and the reason you give is recorded in the audit trail.',
    emergency: 'Emergency',
    chained: 'Re-delegated',
    approve: 'Approve',
    decline: 'Decline',
    revoke: 'Revoke',
    revokeHint:
      'Takes effect at once. Anything still waiting for a decision goes back to you — it was never anybody else’s.',
    declineHint: 'Say why. The person who asked will see it.',
    endReasonHint: 'Recorded, and shown to both people.',
    requested: 'Requested',
    declared: 'In effect',
    approved: 'Approved',
    declined: 'Declined',
    revoked: 'Revoked',
    delegate: 'Who will cover',
    delegateHint: 'They will be able to decide your approvals, on your behalf.',
    startsAt: 'From',
    endsAt: 'Until',
    endsAtHint: 'A delegation always ends. Your organisation sets how long one may run.',
    emergencyEndsAtHint: 'Emergency cover is capped at a few days.',
    permissions: 'What they may do',
    permissionsHint: 'Only what you hold yourself, and only while you still hold it.',
    reason: 'Reason',
    reasonHint: 'Optional. Helps whoever is asked to agree.',
    emergencyReasonHint: 'Required. This is the record of why the usual approval was skipped.',
    revokeReason: 'Why it was revoked',
    declineReason: 'Why it was declined',
    period: 'Period',
    used: 'Used',
    useCount: plural({
      one: '{count} decision',
      other: '{count} decisions',
    }),
    approvedBy: 'Approved by',
    pair: '{delegator} → {delegate}',
    filter: {
      direction: 'Which delegations',
    },
    direction: {
      given: 'Cover I have arranged',
      received: 'Cover I am providing',
      awaiting: 'Waiting for my approval',
    },
    empty: {
      given: 'You have not arranged any cover',
      received: 'Nobody has asked you to cover for them',
      awaiting: 'Nothing is waiting for your approval',
    },
    emptyHint: 'A delegation lets somebody decide your approvals for a set period.',
    status: {
      PENDING_APPROVAL: 'Waiting for approval',
      ACTIVE: 'In effect',
      DECLINED: 'Declined',
      REVOKED: 'Revoked',
      EXPIRED: 'Ended',
    },
  },
  /**
   * Notifications — Phase 12.
   *
   * The type labels are a table rather than the keys themselves, because a key is a routing
   * identifier and a label is a sentence: `workflow.task-assigned` tells a developer where a
   * notification comes from and tells a user nothing.
   */
  notifications: {
    title: 'Notifications',
    subtitle: 'What the product has told you, and what it will tell you next.',
    empty: 'Nothing yet',
    emptyUnread: 'Nothing unread',
    emptyHint: 'Approvals, publications and anything else that needs you will appear here.',
    unread: 'Unread',
    unreadCount: plural({
      one: '{count} unread',
      other: '{count} unread',
    }),
    markRead: 'Mark read',
    markAllRead: 'Mark all read',
    allRead: 'Everything marked read',
    mandatory: 'Cannot be turned off',
    filter: {
      label: 'What to show',
      all: 'Everything',
      unread: 'Unread only',
    },
    channel: {
      email: 'Email',
      inApp: 'In-app',
    },
    digest: {
      label: 'How often',
      immediate: 'As it happens',
      hourly: 'Hourly summary',
      daily: 'Daily summary',
      weekly: 'Weekly summary',
    },
    quietHours: {
      from: 'Quiet from',
      to: 'Quiet until',
      save: 'Save quiet hours',
      clear: 'Clear',
      saved: 'Quiet hours saved',
      hint: 'Urgent notifications are delivered regardless. Everything else is held until the quiet period ends. Times are read in your own timezone.',
    },
    preferences: {
      toggle: 'Preferences',
      title: 'What you receive',
      hint: 'Choose the channels for each kind of notification. Some cannot be turned off — you can still choose where they go.',
      reset: 'Use defaults',
    },
    type: {
      unknown: 'Notification',
      securityNewDevice: 'Sign-in from a new device',
      securityPasswordChanged: 'Password changed',
      securitySessionRevoked: 'Session ended',
      approvalAssigned: 'An approval needs you',
      approvalReminder: 'Approval reminder',
      approvalOverdue: 'Approval overdue',
      documentApproved: 'Document approved',
      documentRejected: 'Document rejected',
      documentChangesRequested: 'Changes requested',
      documentPublished: 'Document published',
      documentCheckedOut: 'Document checked out',
      documentCheckedIn: 'Document checked in',
      delegationRequested: 'Delegation awaiting agreement',
      delegationApproved: 'Delegation in force',
      delegationRevoked: 'Delegation revoked',
      delegationExpired: 'Delegation expired',
      retentionReviewDue: 'Retention review due',
      legalHoldPlaced: 'Legal hold placed',
      legalHoldReleased: 'Legal hold released',
      fileQuarantined: 'File quarantined',
      addressSuppressed: 'Email address suppressed',
      auditChainBroken: 'Audit chain failed verification',
      bulkOperationCompleted: 'Bulk operation finished',
      digestSummary: 'Your notification summary',
    },
  },
  /**
   * The permissions screen — Phase 14.
   *
   * Its own block rather than a section of `documents`, because the vocabulary is the permission
   * model's rather than the library's: "allow", "deny", "the node that decided it" mean the same
   * thing on a folder and on a library, and the screen is reachable from more than one place.
   *
   * The permission *keys* themselves are deliberately not translated. They are the catalogue's
   * identifiers — `document:view` is what the API takes, what the audit payload records and what
   * an administrator searches the trail for — and a localised label beside a key that is not
   * localised anywhere else would be a second name for one thing.
   */
  permissions: {
    areas: {
      document: 'Documents',
      template: 'Templates',
      library: 'Libraries',
      folder: 'Folders',
      workflow: 'Approval workflows',
      delegation: 'Delegations',
      notification: 'Notifications',
      numbering: 'Numbering',
      retention: 'Retention',
      legal_hold: 'Legal holds',
      audit: 'Audit',
      search: 'Search',
      report: 'Reports',
      user: 'Users',
      role: 'Roles',
      org: 'Organisation',
      settings: 'Settings',
      integration: 'Integrations',
      configuration: 'Configuration',
      directory: 'Directory',
    },
    documentAccessHint:
      'Usually access is given on the folder and this document follows it. Add somebody here only for an exception, such as keeping one contract from everyone but the legal team.',
    names: {
      document_view: 'View documents',
      document_download: 'Download documents',
      document_print: 'Print documents',
      document_create: 'Add documents',
      document_edit: 'Edit documents',
      document_submit: 'Send documents for approval',
      document_approve: 'Approve documents',
      document_reject: 'Reject documents',
      document_publish: 'Publish documents',
      document_checkout: 'Check out documents',
      document_checkin: 'Check in documents',
      document_force_checkin: 'Release a document someone else checked out',
      document_move: 'Move documents',
      document_archive: 'Archive documents',
      document_delete: 'Delete documents',
      document_restore: 'Restore deleted documents',
      document_history_view: 'See document history',
      document_permission_manage: 'Decide who can use documents and folders',
      document_sign: 'Sign documents',
      template_manage: 'Manage document templates',
      library_view: 'See libraries',
      library_manage: 'Manage libraries',
      folder_manage: 'Manage folders',
      workflow_manage: 'Manage approval workflows',
      delegation_manage: 'Manage delegations for others',
      notification_manage: 'Manage notification templates',
      numbering_manage: 'Manage numbering rules',
      retention_manage: 'Manage retention policies',
      legal_hold_manage: 'Place and lift legal holds',
      audit_view: 'See the audit trail',
      audit_export: 'Export the audit trail',
      search_all: 'Search everything, whatever the folder',
      report_view: 'See reports',
      report_manage: 'Manage reports',
      user_manage: 'Manage users',
      role_manage: 'Manage roles',
      org_manage: 'Manage the organisation structure',
      settings_manage: 'Manage settings',
      integration_manage: 'Manage API clients, webhooks and sign-in',
      configuration_view: 'See document types and fields',
      directory_view: 'See people and departments in pickers',
    },
    title: 'Permissions',
    subtitle: 'Who can reach {name}, and why.',
    chain: 'Where this sits',
    chainHint: 'Choose somebody below to see how the chain resolves for them.',
    breaksHere: 'stops inheriting here',
    inheritanceWarning:
      'A folder above this one does not inherit permissions. Grants made higher up — including the tenant-wide ones — do not reach here, except for administrative permissions.',
    breakInheritance: 'Stop inheriting here',
    restoreInheritance: 'Inherit from above again',
    inheritanceSaved: 'Inheritance updated.',
    explicit: 'Set on this object',
    explicitHint:
      'Only what is written here. A permission somebody holds through a folder above this one does not appear in this list, and removing a row here will not take it away.',
    noEntries: 'Nothing is set on this object; everything is inherited.',
    effective: 'What one person actually holds',
    effectiveHint:
      'Resolved by the server over the whole chain, with the node that decided each answer. A deny anywhere on the chain wins, however specific a lower allow is.',
    forPerson: 'Resolve for',
    resolve: 'Resolve',
    pickPerson: 'Choose somebody to see what they hold here.',
    subject: 'Subject',
    subjectType: 'Kind',
    permission: 'Permission',
    effect: 'Effect',
    outcome: 'Outcome',
    decidedBy: 'Decided by',
    noNode: 'No node',
    actions: 'Actions',
    choose: 'Choose…',
    user: 'Person',
    role: 'Role',
    department: 'Department',
    allow: 'Allow',
    deny: 'Deny',
    allowed: 'Allowed',
    refused: 'Refused',
    grant: 'Add',
    revoke: 'Remove',
    saved: 'Permissions updated.',
    duplicate: 'That subject already has an entry for this permission on this object.',
    reason: {
      ALLOW: 'an entry on this node',
      DENY: 'a deny on this node',
      ROLE_GRANT: 'their role, tenant-wide',
      CLOSED_BY_DEFAULT: 'nothing grants it',
    },
  },
  /**
   * The library and folder Access screen — 19 Dec 2026 (walkthrough finding C-1).
   *
   * Plain levels rather than catalogue keys: this is the screen a new customer uses to say who may
   * work in a library, and "Add and edit" is the decision they are making, not five keys.
   */
  access: {
    action: 'Access',
    libraryTitle: 'Who can use {name}',
    folderTitle: 'Who can use the folder {name}',
    subtitle:
      'Choose whether this is open to everyone, then who may read it and who may add documents.',
    whoTitle: 'Open or closed',
    open: 'Open to everyone',
    openHintLibrary:
      'Everyone whose role lets them read documents can read here, and authors can add documents. Use the list below to give extra access or to keep somebody out.',
    openHintFolder:
      'This folder follows its library: whoever can use the library can use this folder.',
    closed: 'Only the people listed below',
    closedHint:
      'Nobody else can see this or anything inside it, including administrators, until they are added below. Administrators can still change this screen.',
    closedAbove:
      'A folder above this one is closed, so only people that folder lets in can reach this one.',
    listTitle: 'People, roles and departments',
    listHintOpen:
      'Optional while this is open. Add somebody here to give them more than their role does, or choose No access to keep them out.',
    listHintClosed: 'Only these can reach this now. Add yourself if you need to read it.',
    empty: 'Nobody is listed here yet.',
    who: 'Who',
    kind: 'Kind',
    levelHeader: 'Access',
    levelFor: 'Access for {name}',
    add: 'Add',
    saved: 'Access updated.',
    back: 'Back to the folders',
    custom: plural({
      one: 'Custom ({count} permission)',
      other: 'Custom ({count} permissions)',
    }),
    levelsHint:
      'Read: open, download, print and see the history. Add and edit: also add documents, check out, check in, send for approval and delete drafts. No access: cannot see this at all, whatever their role says.',
    level: {
      READ: 'Read',
      CONTRIBUTE: 'Add and edit',
      NONE: 'No access',
      CUSTOM: 'Custom',
    },
  },
  /**
   * Bulk operations — Phase 16.
   *
   * The outcome names are the reason this block exists rather than a single "succeeded" string.
   * `REFUSED`, `BLOCKED` and `FAILED` are three different things that happened to somebody's
   * selection and call for three different responses, and a screen that translated all three as
   * "failed" would be throwing away the distinction the API went to some trouble to keep.
   */
  bulk: {
    bar: {
      label: 'Selected documents',
      selected: plural({
        one: '{count} selected',
        other: '{count} selected',
      }),
      clear: 'Clear selection',
    },
    action: {
      restore: 'Restore',
      export: 'Export',
      metadata: 'Edit details',
      approve: 'Approve',
    },
    result: {
      title: 'What happened to each item',
      summary: '{applied} of {requested} applied.',
      refusedHint: plural({
        one: '{count} was refused: you do not have access to it.',
        other: '{count} were refused: you do not have access to them.',
      }),
      blockedHint: plural({
        one: '{count} was blocked by a rule, such as a legal hold.',
        other: '{count} were blocked by a rule, such as a legal hold.',
      }),
      failedHint: plural({
        one: '{count} failed unexpectedly. This has been recorded.',
        other: '{count} failed unexpectedly. This has been recorded.',
      }),
      close: 'Close',
      links: 'Download links',
    },
    outcome: {
      APPLIED: 'Applied',
      REFUSED: 'No access',
      BLOCKED: 'Blocked',
      FAILED: 'Failed',
    },
    disabled: {
      noPermission: 'You do not have permission to do this.',
      notDeleted: 'Only deleted documents can be restored.',
    },
  },
  /** Document templates — the controlled starting points documents are created from. */
  templates: {
    title: 'Document templates',
    description: 'The controlled starting points a new document can be created from.',
    list: { searchPlaceholder: 'Search template names' },
    column: {
      name: 'Name',
      documentType: 'Document type',
      confidentiality: 'Confidentiality',
      active: 'In use',
    },
    field: {
      name: 'Name',
      description: 'Description',
      documentType: 'Document type',
      category: 'Category',
      confidentiality: 'Confidentiality',
      defaultFolder: 'Default folder',
      defaultFolderHint: 'Leave blank for a template that can be filed anywhere.',
      body: 'Template file',
      bodyHint: 'A template with no file supplies defaults but cannot start a document.',
      active: 'Available for new documents',
    },
    actions: { create: 'New template', use: 'New document from this template' },
    use: { title: 'New document from a template', submit: 'Create' },
  },
  /**
   * Electronic signatures.
   *
   * "Signed" rather than "digitally signed", deliberately and throughout: ADR-0017 produces a
   * Part 11 electronic signature witnessed by this product, not an eIDAS qualified one, and a
   * label implying a certificate would be the interface asserting something nothing checked.
   */
  signatures: {
    title: 'Signatures',
    empty: 'Nobody has signed this revision.',
    /**
     * Not the same sentence as `empty`, and that is the whole point — Slice 25.
     *
     * "Nobody has signed this revision" is a claim about the record. Saying it because the read
     * failed tells a reader a controlled document carries no attestation when in fact nobody was
     * able to ask, which is the mistake `documents-read-dependency.md` recorded on the permissions
     * screen and the one the unread badge avoids by rendering `null` rather than zero.
     */
    unavailable: 'The signatures on this revision could not be read.',
    /**
     * Two different acts, two different names — and the difference is deliberate.
     *
     * `open` starts a *review*: it shows the statement and signs nothing. `ceremony.submit`
     * completes the attestation. Giving both the same label would put two buttons with one
     * accessible name on screen at once, which a screen-reader user could not tell apart — and
     * would also blur the one distinction the ceremony exists to make.
     */
    open: 'Sign',
    sign: 'Sign this revision',
    field: {
      purpose: 'I am signing as',
      statement: 'Comment',
      password: 'Your password',
      passwordHint: 'Signing asks for your password again, because a signature is not a click.',
      mfaCode: 'Authenticator code',
      /**
       * Shown when the signer's enrolment could not be read — Slice 27. Optional on purpose: they
       * may not owe a code at all, and the server refuses a missing one from somebody who does.
       */
      mfaCodeUnknown:
        'We could not check whether your account uses an authenticator. Enter your code if you have one.',
    },
    purpose: {
      AUTHORSHIP: 'The author of this content',
      REVIEWED: 'A reviewer, raising nothing',
      APPROVAL: 'Approving this for release',
      ACCEPTANCE: 'Accepting this on behalf of the recipient',
      WITNESS: 'A witness to another signature',
    },
    signedBy: '{name} — {purpose}',
    withdrawn: 'Withdrawn',
    withdraw: {
      action: 'Withdraw',
      reason: 'Why are you withdrawing this?',
      submit: 'Withdraw',
      title: 'Withdraw your signature',
      description:
        'Your signature stays on the record, marked withdrawn with your reason. Nothing is deleted, and the trail keeps both acts.',
    },
    verify: {
      action: 'Verify',
      title: 'Signature verification',
      valid: 'The signature is intact.',
      invalid: 'The signature does not verify. This has been recorded.',
      contentChanged: 'The signature is intact but the content it covers has changed.',
      withdrawn: 'This signature was withdrawn by its signer.',
      witnessedBy: 'Witnessed by {witness}',
      statement: 'What was signed',
      checking: 'Verifying\u2026',
      contentIntact: 'The revision still holds the content that was signed.',
      standing: 'This signature stands.',
      algorithm: 'Algorithm {algorithm}',
      failed: 'Verification could not be completed.',
    },
    /**
     * The signing ceremony — Phase 6.6.
     *
     * The wording is part of the control rather than decoration. §11.50 requires the *meaning*
     * of a signature to be manifested, so every string naming an act says what the act is: `sign`
     * above opens a review, `ceremony.submit` completes an attestation, and `ceremony.confirmCheckbox`
     * says out loud that a legally significant record is about to exist. Buttons reading “OK”
     * would satisfy the API and not the regulation.
     *
     * `statementBody` is deliberately **not** in this catalogue and never will be. The attested text
     * comes from the server and is rendered verbatim; translating it would mean displaying one
     * artefact and signing another.
     */
    ceremony: {
      title: 'Sign this revision',
      revisionLabel: 'Revision',
      purposeHint: 'Recorded with your signature, and not changeable afterwards.',
      commentHint: 'Recorded alongside the meaning above. Never a substitute for it.',
      loadingStatement: 'Preparing the statement\u2026',
      steps: {
        review: 'Review',
        confirm: 'Confirm',
        signed: 'Signed',
      },
      statementHeading: 'The statement you are about to sign',
      statementHint:
        'This exact text is what your signature attests. It comes from the server and is shown unchanged.',
      preparedAt:
        'Prepared {date}. Your signature carries the moment you confirm it, not this one.',
      continue: 'Continue',
      back: 'Back to the statement',
      confirmHeading: 'Confirm and sign',
      confirmIntro:
        'You are about to create an electronic signature on {document}, revision {revision}, meaning: {purpose}.',
      confirmCheckbox:
        'I am signing this record electronically, and I understand this is a legally significant act.',
      credentialsHint:
        'Your credentials are proved again as you sign, because a signature needs a second identification component.',
      submit: 'Sign this revision',
      signing: 'Signing\u2026',
      cancel: 'Cancel',
      successTitle: 'Signed',
      successBody: 'Your signature on revision {revision} is recorded.',
      done: 'Close',
    },
    errors: {
      conflict: 'You already hold a signature on this revision for that meaning.',
      changed: 'The signatures on this revision changed. Review them below.',
      rateLimited: 'Too many signing attempts. Wait a few minutes and try again.',
    },
  },
  recycleBin: {
    title: 'Recycle bin',
    subtitle:
      'Everything deleted and not yet disposed of. Restore what should not have gone; the rest leaves on its retention schedule.',
    count: 'Showing {count} of {total}',
    empty: 'Nothing has been deleted',
    emptyHint: 'Deleted documents and folders appear here until their retention period ends.',
    restored: 'Restored',
    restoring: 'Restoring…',
    deletedAt: 'Deleted',
    deletedBy: 'By',
    location: 'Location',
    reason: 'Reason',
    system: 'The system',
    cascaded: 'Removed with the folder above it — restore that folder to bring this back.',
    filter: {
      kind: 'What to show',
      everything: 'Everything',
      documents: 'Documents',
      folders: 'Folders',
    },
    kind: {
      document: 'Document',
      folder: 'Folder',
    },
  },
  /**
   * The dashboard — Phase 13.
   *
   * `tile.forbidden` and `tile.unavailable` are two sentences rather than one, because the API
   * answers two different things and a screen that phrased both as "not available" would send
   * somebody to ask for a permission they already hold.
   */
  dashboard: {
    title: 'Home',
    subtitle: 'What needs your attention right now.',
    myWork: 'My work',
    organisation: 'Organisation',
    organisationHint: 'Across the whole tenant. Each figure needs its own permission.',
    seeAll: 'See all',
    welcome: 'Welcome, {name}',
    startReviewing: 'Start reviewing',
    desk: {
      title: 'On your desk',
      hint: 'The documents you opened last.',
    },
    tile: {
      forbidden: 'You do not have permission to see this figure.',
      unavailable: 'Could not be loaded just now.',
    },
    user: {
      drafts: 'Drafts',
      draftsHint: 'Documents you own that have not been submitted',
      rejected: 'Sent back',
      rejectedHint: 'Rejected or returned to you for changes',
      pending: 'Awaiting my decision',
      pendingHint: 'Including anything you are covering for',
      overdue: 'Overdue',
      overdueHint: 'Past the deadline the workflow set',
      checkedOut: 'Checked out',
      checkedOutHint: 'You are holding the lock on these',
      favorites: 'Favourites',
      unread: 'Unread notifications',
    },
    admin: {
      documents: 'Documents',
      documentsHint: 'By lifecycle status',
      workflow: 'Workflow',
      workflowHint: 'Approvals by state',
      approvals: 'Approvals',
      approvalsPending: 'Pending',
      approvalsOverdue: 'Overdue',
      storage: 'Storage',
      stored: 'Stored',
      referenced: 'Before deduplication',
      saved: 'Saved by deduplication',
      blobs: plural({
        one: '{count} file',
        other: '{count} files',
      }),
      unreferenced: plural({
        one: '{count} unreferenced',
        other: '{count} unreferenced',
      }),
      users: 'Users',
      userState: {
        ACTIVE: 'Active',
        INVITED: 'Invited',
        DISABLED: 'Disabled',
      },
      departments: 'Departments',
      dispositions: 'Due for disposition review',
      legalHolds: 'Records under legal hold',
    },
    recent: {
      title: 'Recently opened',
      empty: 'Nothing opened yet.',
    },
    favorites: {
      title: 'Favourites',
      empty: 'You have not marked anything as a favourite.',
    },
    activity: {
      title: 'My recent activity',
      empty: 'Nothing recorded yet.',
      hint: 'What you did, from the audit trail.',
    },
    delegations: {
      title: 'Delegation',
      empty: 'No cover is in place.',
      given: 'Covered by {name}',
      received: 'Covering for {name}',
      unknownPerson: 'Someone',
      until: 'until {date}',
      indefinite: 'no end date',
    },
  },
  error: {
    VALIDATION_FAILED: 'Some of the details are not valid.',
    NOT_FOUND: 'That item does not exist, or you do not have access to it.',
    FORBIDDEN: 'You do not have permission to do this.',
    UNAUTHENTICATED: 'Sign in to continue.',
    INVALID_TRANSITION: 'That is not a permitted change from the current state.',
    VERSION_CONFLICT: 'Someone else changed this first. Reload and try again.',
    DUPLICATE: 'That already exists.',
    LOCKED: 'This document is checked out by someone else.',
    LEGAL_HOLD: 'This document is under legal hold and cannot be removed.',
    QUOTA_EXCEEDED: 'Your storage quota is full.',
    RATE_LIMITED: 'Too many requests. Wait a moment and try again.',
    UNSUPPORTED_CONTENT: 'That file type is not accepted.',
    CONTENT_NOT_SCANNED: 'This file has not cleared the malware check, so it cannot be used yet.',
    TENANT_READ_ONLY: 'Your organisation is currently read-only.',
    SUBSCRIPTION_REQUIRED: "Your organisation's subscription does not allow this right now.",
    MFA_REQUIRED: 'Enter the code from your authenticator app.',
    FEDERATED_SIGN_IN_REQUIRED: 'This organisation signs in with Munaxa. Use Sign in with Munaxa.',
    REQUEST_IN_PROGRESS:
      'This request is already being processed. Try again in a moment to receive its result.',
    DEPENDENCY_UNAVAILABLE: 'A service this action needs is unavailable.',
    INTERNAL: 'Something went wrong on our side.',
  },
  /**
   * Reports — Phase 15.
   *
   * Three groups, and the split matters. `name.*` and `column.*` are the *catalogue's* keys given
   * English words, so a screen can render `hoursToDecide` as something a person reads. `parameter.*`
   * are the filters. And `scoping.*` are the two sentences that explain why two people running the
   * same report see different totals — the most alarming thing a report can do silently, and the
   * reason it is said on the screen rather than left to be discovered.
   *
   * What is deliberately *not* translated anywhere here: a status, a state, an audit action code, a
   * disposition or a document number. Those are values a person filters and exports by, and a phrase
   * in their place would give one value two names — Phase 9's rule for action codes, restated by
   * Phase 13, and it applies to every cell in a report because a report is the artefact those rules
   * exist to protect.
   */
  reports: {
    title: 'Reports',
    subtitle: 'Ask a question about this organisation, then take the answer with you.',
    available: 'Reports you can run',
    noneAvailable: 'You do not have access to any reports.',
    chooseOne: 'Choose a report to begin.',
    notRunYet: 'Set the filters you need, then run the report.',
    parameters: 'Filters',
    run: 'Run report',
    any: 'Any',
    empty: 'No rows matched those filters.',
    rowCount: plural({
      one: '{count} row',
      other: '{count} rows',
    }),
    scoping: {
      /** Said out loud, because otherwise two colleagues compare totals and one of them panics. */
      reach: 'Scoped to what you can see',
      tenant: 'Whole organisation',
    },
    chart: {
      breakdown: 'Breakdown by the selected dimension',
      trend: 'Approvals started, completed and rejected per month',
    },
    format: {
      csv: 'CSV',
      /** Named for what it is. This is not XLSX, and calling it Excel would claim a container
       *  this product never wrote — see the reporting module's catalogue. */
      spreadsheet: 'Excel (SpreadsheetML)',
      pdf: 'PDF',
    },
    export: {
      queued: 'The export was queued. It will appear below when it is ready.',
      failed: 'The export could not be started.',
    },
    exports: {
      title: 'Recent exports',
      download: 'Download',
      truncated: 'Truncated',
      lossy: 'Some characters could not be rendered',
    },
    definitions: {
      title: 'Saved reports',
      save: 'Save these filters',
      saved: 'Saved.',
      failed: 'That could not be saved.',
      remove: 'Remove',
      namePrompt: 'Name this saved report',
    },
    name: {
      documents: 'Documents',
      documentsByDimension: 'Documents by dimension',
      approvals: 'Approvals',
      workflow: 'Workflow over time',
      storage: 'Storage',
      departments: 'Departments',
      users: 'Users',
      deletedDocuments: 'Deleted documents',
      expiredDocuments: 'Expired documents',
      audit: 'Audit',
    },
    parameter: {
      from: 'From',
      to: 'To',
      libraryId: 'Library',
      folderId: 'Folder',
      documentTypeId: 'Document type',
      categoryId: 'Category',
      ownerUserId: 'Owner',
      status: 'Status',
      state: 'State',
      dimension: 'Group by',
      assigneeId: 'Assignee',
      overdueOnly: 'Overdue only',
      action: 'Action',
      actorId: 'Actor',
      subjectType: 'Subject type',
      outcome: 'Outcome',
    },
    column: {
      documentNumber: 'Number',
      title: 'Title',
      status: 'Status',
      documentType: 'Type',
      category: 'Category',
      confidentiality: 'Confidentiality',
      library: 'Library',
      folderPath: 'Folder',
      owner: 'Owner',
      revisionCount: 'Revisions',
      createdAt: 'Created',
      updatedAt: 'Updated',
      label: 'Group',
      count: 'Count',
      documentTitle: 'Document',
      stage: 'Stage',
      assignee: 'Assignee',
      state: 'State',
      assignedAt: 'Assigned',
      dueAt: 'Due',
      decidedAt: 'Decided',
      hoursToDecide: 'Hours to decide',
      overdue: 'Overdue',
      period: 'Month',
      started: 'Started',
      completed: 'Completed',
      rejected: 'Rejected',
      running: 'Running',
      documents: 'Documents',
      revisions: 'Revisions',
      storedBytes: 'Stored bytes',
      referencedBytes: 'Referenced bytes',
      department: 'Department',
      entity: 'Entity',
      members: 'Members',
      managers: 'Managers',
      displayName: 'Name',
      email: 'Email address',
      roles: 'Roles',
      mfaEnrolled: 'Second factor',
      lastSignInAt: 'Last signed in',
      deletedAt: 'Deleted',
      deletedBy: 'Deleted by',
      deleteReason: 'Reason',
      cascaded: 'By cascade',
      trigger: 'Trigger',
      disposition: 'Disposition',
      overdueDays: 'Days overdue',
      onLegalHold: 'On legal hold',
      occurredAt: 'Occurred',
      action: 'Action',
      outcome: 'Outcome',
      subjectType: 'Subject type',
      subjectId: 'Subject',
      actor: 'Actor',
      reason: 'Reason',
    },
  },
} as const;

/**
 * The catalogue's *shape*, with the English strings widened back to `string`.
 *
 * `en` is `as const` so that every key is known statically; without this widening the Arabic
 * catalogue would have to contain the English text to satisfy the type, which is the exact
 * opposite of the point.
 */
export type Catalogue = Widen<typeof en>;

type Widen<T> = {
  [K in keyof T]: T[K] extends string
    ? string
    : // A plural message is a leaf, not a group — Phase 7.4. Widening *into* one would strip the
      // brand that keeps `MessageKey` free of `…rowCount.one`, and would let the Arabic catalogue
      // satisfy the type with a plain string where a set of forms is required.
      T[K] extends PluralMessage
      ? PluralMessage
      : Widen<T[K]>;
};
