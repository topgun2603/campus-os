/**
 * The lists a school starts with.
 *
 * Presets, exactly as the roles are: we ship a sensible set, the school clones
 * and tightens. Nothing here is a constraint - every one of these can be
 * relabelled, reordered, retired or added to in Settings, and a school that
 * needs a list we never thought of makes its own.
 *
 * What is NOT here matters as much. Payroll run status, invoice status, student
 * status and payment state are application states: code branches on them and
 * they live in CHECK constraints. A school renaming 'paid' would not rename the
 * code that reads it, so those are not offered for editing.
 */
export interface LookupSeedOption {
  value: string;
  label: string;
}

export interface LookupSeedList {
  key: string;
  name: string;
  description: string;
  options: LookupSeedOption[];
}

export const DEFAULT_LISTS: readonly LookupSeedList[] = [
  {
    key: 'gender',
    name: 'Gender',
    // The third option is here because UDISE+ requires it on the annual
    // return, not as an opinion: a school that files that form needs somewhere
    // to record it. A school that does not want it retires the option, which
    // is precisely what the settings screen is for.
    description: 'Offered on the student and staff forms. UDISE+ returns expect three categories.',
    options: [
      { value: 'male', label: 'Male' },
      { value: 'female', label: 'Female' },
      { value: 'transgender', label: 'Transgender' },
    ],
  },
  {
    key: 'student_category',
    name: 'Category',
    description: 'Reservation category, as the state reports it.',
    options: [
      { value: 'general', label: 'General' },
      { value: 'obc', label: 'OBC' },
      { value: 'sc', label: 'SC' },
      { value: 'st', label: 'ST' },
      { value: 'ews', label: 'EWS' },
    ],
  },
  {
    key: 'blood_group',
    name: 'Blood group',
    description: 'On the student record, for the school nurse and the transport office.',
    // Conventional order, not alphabetical. This is the reason `ordinal`
    // exists: alphabetical would put AB+ first, which no medical form does.
    options: [
      { value: 'o_pos', label: 'O+' },
      { value: 'o_neg', label: 'O−' },
      { value: 'a_pos', label: 'A+' },
      { value: 'a_neg', label: 'A−' },
      { value: 'b_pos', label: 'B+' },
      { value: 'b_neg', label: 'B−' },
      { value: 'ab_pos', label: 'AB+' },
      { value: 'ab_neg', label: 'AB−' },
    ],
  },
  {
    key: 'religion',
    name: 'Religion',
    description: 'Asked on admission forms in most states. Optional on the record.',
    options: [
      { value: 'hindu', label: 'Hindu' },
      { value: 'muslim', label: 'Muslim' },
      { value: 'christian', label: 'Christian' },
      { value: 'sikh', label: 'Sikh' },
      { value: 'buddhist', label: 'Buddhist' },
      { value: 'jain', label: 'Jain' },
      { value: 'parsi', label: 'Parsi' },
      { value: 'other', label: 'Other' },
      { value: 'not_stated', label: 'Not stated' },
    ],
  },
  {
    key: 'staff_designation',
    name: 'Staff designation',
    description: 'Job titles on the staff register. Add your own as the school grows.',
    options: [
      { value: 'principal', label: 'Principal' },
      { value: 'vice_principal', label: 'Vice Principal' },
      { value: 'hod', label: 'Head of Department' },
      { value: 'teacher', label: 'Teacher' },
      { value: 'assistant_teacher', label: 'Assistant Teacher' },
      { value: 'librarian', label: 'Librarian' },
      { value: 'accountant', label: 'Accountant' },
      { value: 'clerk', label: 'Clerk' },
      { value: 'driver', label: 'Driver' },
      { value: 'support_staff', label: 'Support Staff' },
    ],
  },
  {
    key: 'relationship',
    name: 'Guardian relationship',
    description: 'How a guardian relates to the student.',
    options: [
      { value: 'mother', label: 'Mother' },
      { value: 'father', label: 'Father' },
      { value: 'grandmother', label: 'Grandmother' },
      { value: 'grandfather', label: 'Grandfather' },
      { value: 'guardian', label: 'Legal guardian' },
      { value: 'sibling', label: 'Sibling' },
    ],
  },
  {
    key: 'leaving_reason',
    name: 'Reason for leaving',
    description: 'Recorded when a student is withdrawn, and printed on the leaving certificate.',
    options: [
      { value: 'transfer', label: 'Transferred to another school' },
      { value: 'relocation', label: 'Family relocated' },
      { value: 'completed', label: 'Completed schooling' },
      { value: 'financial', label: 'Financial reasons' },
      { value: 'other', label: 'Other' },
    ],
  },
];
