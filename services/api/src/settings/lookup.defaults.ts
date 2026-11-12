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
      { value: 'pgt', label: 'Post Graduate Teacher (PGT)' },
      { value: 'tgt', label: 'Trained Graduate Teacher (TGT)' },
      { value: 'prt', label: 'Primary Teacher (PRT)' },
      { value: 'teacher', label: 'Teacher' },
      { value: 'assistant_teacher', label: 'Assistant Teacher' },
      { value: 'librarian', label: 'Librarian' },
      { value: 'accountant', label: 'Accountant' },
      { value: 'clerk', label: 'Clerk' },
      { value: 'driver', label: 'Driver' },
      { value: 'support_staff', label: 'Support Staff' },
    ],
  },
  // The three below arrived with the full staff form (S4-API-77); 0278 gives
  // them to schools opened before it.
  {
    key: 'staff_department',
    name: 'Department',
    description: 'Departments on the staff register and the staff form.',
    options: [
      { value: 'academics', label: 'Academics' },
      { value: 'science', label: 'Science' },
      { value: 'mathematics', label: 'Mathematics' },
      { value: 'languages', label: 'Languages' },
      { value: 'social_science', label: 'Social Science' },
      { value: 'computer_science', label: 'Computer Science' },
      { value: 'physical_education', label: 'Physical Education' },
      { value: 'arts', label: 'Arts' },
      { value: 'administration', label: 'Administration' },
      { value: 'accounts', label: 'Accounts' },
      { value: 'library', label: 'Library' },
      { value: 'transport', label: 'Transport' },
      { value: 'housekeeping', label: 'Housekeeping' },
    ],
  },
  {
    key: 'employment_type',
    name: 'Employment type',
    description: 'How a member of staff is employed.',
    options: [
      { value: 'permanent', label: 'Permanent' },
      { value: 'probation', label: 'On probation' },
      { value: 'contract', label: 'Contract' },
      { value: 'part_time', label: 'Part-time' },
      { value: 'visiting', label: 'Visiting' },
    ],
  },
  {
    key: 'staff_document_type',
    name: 'Staff document type',
    description: 'What a document uploaded to a staff record is.',
    options: [
      { value: 'class_10', label: 'Class 10 mark sheet' },
      { value: 'class_12', label: 'Class 12 mark sheet' },
      { value: 'degree', label: 'Degree certificate' },
      { value: 'post_graduation', label: 'Post-graduation certificate' },
      { value: 'b_ed', label: 'B.Ed. certificate' },
      { value: 'other_qualification', label: 'Other qualification' },
      { value: 'experience_letter', label: 'Experience letter' },
      { value: 'id_proof', label: 'ID proof' },
      { value: 'address_proof', label: 'Address proof' },
      { value: 'other', label: 'Other' },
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
