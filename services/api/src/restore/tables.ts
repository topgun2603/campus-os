/**
 * What restoring one school does to each table (S4-PLT-45).
 *
 * Every table in the database is named here, on purpose. A new table is a new
 * question - does rewinding a school rewind this? - and the tool refuses to run
 * until somebody has answered it, rather than quietly leaving a table behind or
 * quietly rewinding something it should not. test/restore-school.test.mjs walks
 * the migrated catalogue and fails while the two disagree, so a migration adding
 * a table finds out here and not during a recovery.
 *
 *   rewind    Make the school's rows match the restored copy: rows added since
 *             go, rows removed come back, rows changed change back.
 *   money     A rewind that takes rows recording real money, or the numbers on
 *             them. The gateway and the bank do not rewind, so the second
 *             operator has to say they know before it runs.
 *   append    Copy back what is missing, change and remove nothing. The trail of
 *             what happened after the restore point is still true afterwards.
 *   clear     The school's rows are removed and none are copied. Live sign-ins
 *             and one-time codes from an earlier time must not work again.
 *   keep      Not the school's history to rewind: the platform's own facts about
 *             it, or state that means something only now. Left as it is. If a
 *             kept row needs a row the rewind removes, the restore is refused.
 *   global    Has no tenant_id. Shared by every school; never written.
 */
export type Treatment = 'rewind' | 'money' | 'append' | 'clear' | 'keep' | 'global';

const GLOBAL = ['admission_stage', 'admission_transition', 'schema_migration', 'tenant'];

const APPEND = ['audit_event'];

const CLEAR = [
  // Everybody signs in again. An old session must not outlive a revocation that
  // happened after the restore point.
  'auth_session',
  'firebase_proof',
  'otp_challenge',
  'two_factor_challenge',
];

const KEEP = [
  // The platform's own facts: what the school is on and pays, and our records.
  'ai_addon_switch',
  'app_build_floor',
  'impersonation_grant',
  'market_category',
  'market_fee',
  'module_price',
  'network_commission',
  'network_commission_proposal',
  'operator_recovery_code',
  'operator_two_factor',
  'plan',
  'platform_announcement',
  'platform_board_template',
  'platform_commission_credit_note',
  'platform_commission_invoice',
  'platform_commission_invoice_line',
  'platform_dunning_event',
  'platform_dunning_policy',
  'platform_feature_flag',
  'platform_health_event',
  'platform_import',
  'platform_integration',
  'platform_invoice',
  'platform_invoice_terms',
  'platform_lead',
  'platform_lead_stage',
  'platform_quote',
  'platform_renewal_touch',
  'platform_state_holiday',
  'platform_support_reply',
  'platform_support_target',
  'product_price',
  'school_restore_rehearsal',
  'school_restore_request',
  'seller_pricing',
  'tenant_module_switch',
  'tenant_plan_change',
  'tenant_product_change',
  'whatsapp_template',
  // Positions in the mobile change feed, which only ever move forward. Rewinding
  // them would tell a phone that history it has already seen has not happened.
  // A phone holding rows from after the restore point is S4-PLT-53.
  'sync_horizon',
  'sync_tombstone',
];

const MONEY = [
  'course_credit_note',
  'course_order',
  'donation',
  'donation_receipt',
  'donation_receipt_series',
  'fee_concession_scheme',
  'invoice',
  'invoice_concession',
  'invoice_line',
  'invoice_series',
  'journal_entry',
  'journal_line',
  'ledger_account',
  'mandate_debit',
  'market_creator_payout',
  'network_purchase',
  'network_refund_request',
  'payment',
  'payment_mandate',
  'payout_account',
  'payout_account_proposal',
  'payroll_run',
  'payslip',
  'payslip_line',
  'seller_charge',
  'seller_concession',
  'settlement',
  'store_checkout',
  'store_order',
  'store_order_line',
  'store_order_refund',
  'vendor_month_sales',
  'vendor_payable',
];

const REWIND = [
  'admission_application',
  'admission_stage_event',
  'ai_addon_setting',
  'ai_proposal',
  'alumni_give_back',
  'alumnus',
  'answer_sheet_scan',
  'answer_sheet_scan_purge',
  'app_user',
  'appraisal_cycle',
  'appraisal_score',
  'approval_request',
  'assignment_definition',
  'assignment_file',
  'assignment_submission',
  'attendance_mark',
  'branch',
  'campus_weekly_off',
  'certificate',
  'certificate_series',
  'certificate_type',
  'chat_attachment',
  'chat_channel',
  'chat_channel_member',
  'chat_message',
  'chat_message_edit',
  'chat_message_reaction',
  'chat_message_report',
  'class',
  'class_subject',
  'consent_record',
  'consent_text',
  'content_item',
  'content_progress',
  'content_text',
  'content_text_image',
  'content_transcript_cue',
  'content_video',
  'course',
  'course_enrolment',
  'course_entitlement',
  'course_item',
  'course_listing',
  'creator_kyc',
  'creator_kyc_review',
  'creator_profile',
  'creator_short',
  'data_request',
  'device_token',
  'donation_campaign',
  'donation_registration',
  'exam',
  'exam_mark',
  'exam_mark_sheet',
  'exam_paper',
  'exam_paper_item',
  'facility_booking',
  'facility_space',
  'facility_ticket',
  'family',
  'family_school_link',
  'fee_head',
  'fee_structure',
  'fee_structure_line',
  'grading_scale',
  'guardian_link',
  'guardian_link_code',
  'homework',
  'homework_attachment',
  'homework_file',
  'homework_hand_in',
  'homework_marking',
  'homework_submission',
  'hostel_allotment',
  'hostel_bed',
  'hostel_block',
  'hostel_room',
  'inventory_asset',
  'learner_profile',
  'learning_day',
  'leave_request',
  'leave_type',
  'library_copy',
  'library_loan',
  'library_policy',
  'library_title',
  'lookup_list',
  'lookup_option',
  'market_creator_suspension',
  'market_doubt',
  'market_doubt_comment',
  'market_doubt_report',
  'market_report',
  'market_review',
  'market_seller_profile',
  'market_short',
  'market_short_like',
  'market_short_report',
  'network_buyer_alias',
  'network_catalogue_entry',
  'network_lesson_progress',
  'network_review',
  'network_review_preview',
  'notification',
  'notification_preference',
  'notification_setting',
  'nps_response',
  'open_minor_consent',
  'period',
  'practice_attempt',
  'practice_set',
  'practice_set_item',
  'print_file',
  'pupil_consent',
  'question_bank_item',
  'quiz_attempt',
  'quiz_definition',
  'role',
  'role_grant',
  'role_permission',
  'salary_component',
  'school_calendar_entry',
  'school_event',
  'school_feature_flag',
  'section',
  'sms_message',
  'sms_sender',
  'sms_template',
  'staff',
  'staff_salary',
  'store_catalogue_item',
  'student',
  'student_guardian',
  'subject',
  'substitution',
  'support_message',
  'support_ticket',
  'teacher_load',
  'teacher_subject',
  'timetable_entry',
  'timetable_proposal',
  'transport_assignment',
  'transport_boarding',
  'transport_check_item',
  'transport_crew',
  'transport_not_riding',
  'transport_paper',
  'transport_position',
  'transport_pre_trip_check',
  'transport_pre_trip_photo',
  'transport_route',
  'transport_stop',
  'transport_stop_change',
  'transport_trip',
  'transport_vehicle',
  'transport_vehicle_log',
  'user_credential',
  'user_notice',
  'vendor',
  'vendor_bank_change',
  'vendor_buyer_school',
  'vendor_kyc_event',
  'vendor_school',
  'vendor_sku',
  'vendor_sku_image',
  'vendor_sku_price_tier',
  'vendor_sku_variant',
  'vendor_user',
  'video_webhook_event',
  'white_label_brand',
];

const entries = (names: readonly string[], treatment: Treatment) =>
  names.map((name) => [name, treatment] as const);

export const TABLE_TREATMENTS: ReadonlyMap<string, Treatment> = new Map([
  ...entries(GLOBAL, 'global'),
  ...entries(APPEND, 'append'),
  ...entries(CLEAR, 'clear'),
  ...entries(KEEP, 'keep'),
  ...entries(MONEY, 'money'),
  ...entries(REWIND, 'rewind'),
]);

/**
 * Messages still waiting to go, in the copy, went or were dropped after it was
 * taken. Sending them again is a parent told twice, or told something no longer
 * true, so whatever comes back queued is marked as not sent. The SQL assigns
 * what the status checks of 0098 and 0019 require alongside the status.
 */
export const QUEUED_MESSAGES: readonly { table: string; sql: string }[] = [
  {
    table: 'notification',
    sql: `UPDATE notification SET status = 'skipped', skip_reason = 'restored_from_backup'
           WHERE tenant_id = $1 AND status = 'queued'`,
  },
  {
    table: 'sms_message',
    sql: `UPDATE sms_message SET status = 'failed', failure = 'Not sent: the school was restored from a backup'
           WHERE tenant_id = $1 AND status = 'queued'`,
  },
];
