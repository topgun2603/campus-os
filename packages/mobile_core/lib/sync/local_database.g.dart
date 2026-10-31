// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'local_database.dart';

// ignore_for_file: type=lint
class $StudentsTable extends Students
    with TableInfo<$StudentsTable, LocalStudent> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $StudentsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _branchIdMeta = const VerificationMeta(
    'branchId',
  );
  @override
  late final GeneratedColumn<String> branchId = GeneratedColumn<String>(
    'branch_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sectionIdMeta = const VerificationMeta(
    'sectionId',
  );
  @override
  late final GeneratedColumn<String> sectionId = GeneratedColumn<String>(
    'section_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _admissionNoMeta = const VerificationMeta(
    'admissionNo',
  );
  @override
  late final GeneratedColumn<String> admissionNo = GeneratedColumn<String>(
    'admission_no',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fullNameMeta = const VerificationMeta(
    'fullName',
  );
  @override
  late final GeneratedColumn<String> fullName = GeneratedColumn<String>(
    'full_name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _dateOfBirthMeta = const VerificationMeta(
    'dateOfBirth',
  );
  @override
  late final GeneratedColumn<String> dateOfBirth = GeneratedColumn<String>(
    'date_of_birth',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _genderMeta = const VerificationMeta('gender');
  @override
  late final GeneratedColumn<String> gender = GeneratedColumn<String>(
    'gender',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _statusMeta = const VerificationMeta('status');
  @override
  late final GeneratedColumn<String> status = GeneratedColumn<String>(
    'status',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _photoUpdatedAtMeta = const VerificationMeta(
    'photoUpdatedAt',
  );
  @override
  late final GeneratedColumn<String> photoUpdatedAt = GeneratedColumn<String>(
    'photo_updated_at',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _medicalNotesMeta = const VerificationMeta(
    'medicalNotes',
  );
  @override
  late final GeneratedColumn<String> medicalNotes = GeneratedColumn<String>(
    'medical_notes',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _counsellorNotesMeta = const VerificationMeta(
    'counsellorNotes',
  );
  @override
  late final GeneratedColumn<String> counsellorNotes = GeneratedColumn<String>(
    'counsellor_notes',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<String> updatedAt = GeneratedColumn<String>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _syncEpochMeta = const VerificationMeta(
    'syncEpoch',
  );
  @override
  late final GeneratedColumn<int> syncEpoch = GeneratedColumn<int>(
    'sync_epoch',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    branchId,
    sectionId,
    admissionNo,
    fullName,
    dateOfBirth,
    gender,
    status,
    photoUpdatedAt,
    medicalNotes,
    counsellorNotes,
    updatedAt,
    syncEpoch,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'students';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalStudent> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('branch_id')) {
      context.handle(
        _branchIdMeta,
        branchId.isAcceptableOrUnknown(data['branch_id']!, _branchIdMeta),
      );
    } else if (isInserting) {
      context.missing(_branchIdMeta);
    }
    if (data.containsKey('section_id')) {
      context.handle(
        _sectionIdMeta,
        sectionId.isAcceptableOrUnknown(data['section_id']!, _sectionIdMeta),
      );
    }
    if (data.containsKey('admission_no')) {
      context.handle(
        _admissionNoMeta,
        admissionNo.isAcceptableOrUnknown(
          data['admission_no']!,
          _admissionNoMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_admissionNoMeta);
    }
    if (data.containsKey('full_name')) {
      context.handle(
        _fullNameMeta,
        fullName.isAcceptableOrUnknown(data['full_name']!, _fullNameMeta),
      );
    } else if (isInserting) {
      context.missing(_fullNameMeta);
    }
    if (data.containsKey('date_of_birth')) {
      context.handle(
        _dateOfBirthMeta,
        dateOfBirth.isAcceptableOrUnknown(
          data['date_of_birth']!,
          _dateOfBirthMeta,
        ),
      );
    }
    if (data.containsKey('gender')) {
      context.handle(
        _genderMeta,
        gender.isAcceptableOrUnknown(data['gender']!, _genderMeta),
      );
    }
    if (data.containsKey('status')) {
      context.handle(
        _statusMeta,
        status.isAcceptableOrUnknown(data['status']!, _statusMeta),
      );
    } else if (isInserting) {
      context.missing(_statusMeta);
    }
    if (data.containsKey('photo_updated_at')) {
      context.handle(
        _photoUpdatedAtMeta,
        photoUpdatedAt.isAcceptableOrUnknown(
          data['photo_updated_at']!,
          _photoUpdatedAtMeta,
        ),
      );
    }
    if (data.containsKey('medical_notes')) {
      context.handle(
        _medicalNotesMeta,
        medicalNotes.isAcceptableOrUnknown(
          data['medical_notes']!,
          _medicalNotesMeta,
        ),
      );
    }
    if (data.containsKey('counsellor_notes')) {
      context.handle(
        _counsellorNotesMeta,
        counsellorNotes.isAcceptableOrUnknown(
          data['counsellor_notes']!,
          _counsellorNotesMeta,
        ),
      );
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('sync_epoch')) {
      context.handle(
        _syncEpochMeta,
        syncEpoch.isAcceptableOrUnknown(data['sync_epoch']!, _syncEpochMeta),
      );
    } else if (isInserting) {
      context.missing(_syncEpochMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalStudent map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalStudent(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      branchId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}branch_id'],
      )!,
      sectionId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}section_id'],
      ),
      admissionNo: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}admission_no'],
      )!,
      fullName: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}full_name'],
      )!,
      dateOfBirth: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}date_of_birth'],
      ),
      gender: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}gender'],
      ),
      status: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}status'],
      )!,
      photoUpdatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}photo_updated_at'],
      ),
      medicalNotes: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}medical_notes'],
      ),
      counsellorNotes: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}counsellor_notes'],
      ),
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}updated_at'],
      )!,
      syncEpoch: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sync_epoch'],
      )!,
    );
  }

  @override
  $StudentsTable createAlias(String alias) {
    return $StudentsTable(attachedDatabase, alias);
  }
}

class LocalStudent extends DataClass implements Insertable<LocalStudent> {
  final String id;
  final String branchId;
  final String? sectionId;
  final String admissionNo;
  final String fullName;

  /// `yyyy-mm-dd`, as served. Dates stay text: a date has no time zone, and
  /// turning it into a DateTime is how a birthday moves a day.
  final String? dateOfBirth;
  final String? gender;

  /// enrolled, suspended, withdrawn or alumni.
  final String status;
  final String? photoUpdatedAt;

  /// Null both when empty and when this person's role may not read it: the
  /// feed leaves a withheld field out, and an upsert replaces the whole row,
  /// so a mask that tightens takes the note off the phone too.
  final String? medicalNotes;
  final String? counsellorNotes;

  /// The server's, as served (ISO 8601). Shown, never compared: ordering is
  /// the cursor's job.
  final String updatedAt;
  final int syncEpoch;
  const LocalStudent({
    required this.id,
    required this.branchId,
    this.sectionId,
    required this.admissionNo,
    required this.fullName,
    this.dateOfBirth,
    this.gender,
    required this.status,
    this.photoUpdatedAt,
    this.medicalNotes,
    this.counsellorNotes,
    required this.updatedAt,
    required this.syncEpoch,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['branch_id'] = Variable<String>(branchId);
    if (!nullToAbsent || sectionId != null) {
      map['section_id'] = Variable<String>(sectionId);
    }
    map['admission_no'] = Variable<String>(admissionNo);
    map['full_name'] = Variable<String>(fullName);
    if (!nullToAbsent || dateOfBirth != null) {
      map['date_of_birth'] = Variable<String>(dateOfBirth);
    }
    if (!nullToAbsent || gender != null) {
      map['gender'] = Variable<String>(gender);
    }
    map['status'] = Variable<String>(status);
    if (!nullToAbsent || photoUpdatedAt != null) {
      map['photo_updated_at'] = Variable<String>(photoUpdatedAt);
    }
    if (!nullToAbsent || medicalNotes != null) {
      map['medical_notes'] = Variable<String>(medicalNotes);
    }
    if (!nullToAbsent || counsellorNotes != null) {
      map['counsellor_notes'] = Variable<String>(counsellorNotes);
    }
    map['updated_at'] = Variable<String>(updatedAt);
    map['sync_epoch'] = Variable<int>(syncEpoch);
    return map;
  }

  StudentsCompanion toCompanion(bool nullToAbsent) {
    return StudentsCompanion(
      id: Value(id),
      branchId: Value(branchId),
      sectionId: sectionId == null && nullToAbsent
          ? const Value.absent()
          : Value(sectionId),
      admissionNo: Value(admissionNo),
      fullName: Value(fullName),
      dateOfBirth: dateOfBirth == null && nullToAbsent
          ? const Value.absent()
          : Value(dateOfBirth),
      gender: gender == null && nullToAbsent
          ? const Value.absent()
          : Value(gender),
      status: Value(status),
      photoUpdatedAt: photoUpdatedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(photoUpdatedAt),
      medicalNotes: medicalNotes == null && nullToAbsent
          ? const Value.absent()
          : Value(medicalNotes),
      counsellorNotes: counsellorNotes == null && nullToAbsent
          ? const Value.absent()
          : Value(counsellorNotes),
      updatedAt: Value(updatedAt),
      syncEpoch: Value(syncEpoch),
    );
  }

  factory LocalStudent.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalStudent(
      id: serializer.fromJson<String>(json['id']),
      branchId: serializer.fromJson<String>(json['branchId']),
      sectionId: serializer.fromJson<String?>(json['sectionId']),
      admissionNo: serializer.fromJson<String>(json['admissionNo']),
      fullName: serializer.fromJson<String>(json['fullName']),
      dateOfBirth: serializer.fromJson<String?>(json['dateOfBirth']),
      gender: serializer.fromJson<String?>(json['gender']),
      status: serializer.fromJson<String>(json['status']),
      photoUpdatedAt: serializer.fromJson<String?>(json['photoUpdatedAt']),
      medicalNotes: serializer.fromJson<String?>(json['medicalNotes']),
      counsellorNotes: serializer.fromJson<String?>(json['counsellorNotes']),
      updatedAt: serializer.fromJson<String>(json['updatedAt']),
      syncEpoch: serializer.fromJson<int>(json['syncEpoch']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'branchId': serializer.toJson<String>(branchId),
      'sectionId': serializer.toJson<String?>(sectionId),
      'admissionNo': serializer.toJson<String>(admissionNo),
      'fullName': serializer.toJson<String>(fullName),
      'dateOfBirth': serializer.toJson<String?>(dateOfBirth),
      'gender': serializer.toJson<String?>(gender),
      'status': serializer.toJson<String>(status),
      'photoUpdatedAt': serializer.toJson<String?>(photoUpdatedAt),
      'medicalNotes': serializer.toJson<String?>(medicalNotes),
      'counsellorNotes': serializer.toJson<String?>(counsellorNotes),
      'updatedAt': serializer.toJson<String>(updatedAt),
      'syncEpoch': serializer.toJson<int>(syncEpoch),
    };
  }

  LocalStudent copyWith({
    String? id,
    String? branchId,
    Value<String?> sectionId = const Value.absent(),
    String? admissionNo,
    String? fullName,
    Value<String?> dateOfBirth = const Value.absent(),
    Value<String?> gender = const Value.absent(),
    String? status,
    Value<String?> photoUpdatedAt = const Value.absent(),
    Value<String?> medicalNotes = const Value.absent(),
    Value<String?> counsellorNotes = const Value.absent(),
    String? updatedAt,
    int? syncEpoch,
  }) => LocalStudent(
    id: id ?? this.id,
    branchId: branchId ?? this.branchId,
    sectionId: sectionId.present ? sectionId.value : this.sectionId,
    admissionNo: admissionNo ?? this.admissionNo,
    fullName: fullName ?? this.fullName,
    dateOfBirth: dateOfBirth.present ? dateOfBirth.value : this.dateOfBirth,
    gender: gender.present ? gender.value : this.gender,
    status: status ?? this.status,
    photoUpdatedAt: photoUpdatedAt.present
        ? photoUpdatedAt.value
        : this.photoUpdatedAt,
    medicalNotes: medicalNotes.present ? medicalNotes.value : this.medicalNotes,
    counsellorNotes: counsellorNotes.present
        ? counsellorNotes.value
        : this.counsellorNotes,
    updatedAt: updatedAt ?? this.updatedAt,
    syncEpoch: syncEpoch ?? this.syncEpoch,
  );
  LocalStudent copyWithCompanion(StudentsCompanion data) {
    return LocalStudent(
      id: data.id.present ? data.id.value : this.id,
      branchId: data.branchId.present ? data.branchId.value : this.branchId,
      sectionId: data.sectionId.present ? data.sectionId.value : this.sectionId,
      admissionNo: data.admissionNo.present
          ? data.admissionNo.value
          : this.admissionNo,
      fullName: data.fullName.present ? data.fullName.value : this.fullName,
      dateOfBirth: data.dateOfBirth.present
          ? data.dateOfBirth.value
          : this.dateOfBirth,
      gender: data.gender.present ? data.gender.value : this.gender,
      status: data.status.present ? data.status.value : this.status,
      photoUpdatedAt: data.photoUpdatedAt.present
          ? data.photoUpdatedAt.value
          : this.photoUpdatedAt,
      medicalNotes: data.medicalNotes.present
          ? data.medicalNotes.value
          : this.medicalNotes,
      counsellorNotes: data.counsellorNotes.present
          ? data.counsellorNotes.value
          : this.counsellorNotes,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      syncEpoch: data.syncEpoch.present ? data.syncEpoch.value : this.syncEpoch,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalStudent(')
          ..write('id: $id, ')
          ..write('branchId: $branchId, ')
          ..write('sectionId: $sectionId, ')
          ..write('admissionNo: $admissionNo, ')
          ..write('fullName: $fullName, ')
          ..write('dateOfBirth: $dateOfBirth, ')
          ..write('gender: $gender, ')
          ..write('status: $status, ')
          ..write('photoUpdatedAt: $photoUpdatedAt, ')
          ..write('medicalNotes: $medicalNotes, ')
          ..write('counsellorNotes: $counsellorNotes, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    branchId,
    sectionId,
    admissionNo,
    fullName,
    dateOfBirth,
    gender,
    status,
    photoUpdatedAt,
    medicalNotes,
    counsellorNotes,
    updatedAt,
    syncEpoch,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalStudent &&
          other.id == this.id &&
          other.branchId == this.branchId &&
          other.sectionId == this.sectionId &&
          other.admissionNo == this.admissionNo &&
          other.fullName == this.fullName &&
          other.dateOfBirth == this.dateOfBirth &&
          other.gender == this.gender &&
          other.status == this.status &&
          other.photoUpdatedAt == this.photoUpdatedAt &&
          other.medicalNotes == this.medicalNotes &&
          other.counsellorNotes == this.counsellorNotes &&
          other.updatedAt == this.updatedAt &&
          other.syncEpoch == this.syncEpoch);
}

class StudentsCompanion extends UpdateCompanion<LocalStudent> {
  final Value<String> id;
  final Value<String> branchId;
  final Value<String?> sectionId;
  final Value<String> admissionNo;
  final Value<String> fullName;
  final Value<String?> dateOfBirth;
  final Value<String?> gender;
  final Value<String> status;
  final Value<String?> photoUpdatedAt;
  final Value<String?> medicalNotes;
  final Value<String?> counsellorNotes;
  final Value<String> updatedAt;
  final Value<int> syncEpoch;
  final Value<int> rowid;
  const StudentsCompanion({
    this.id = const Value.absent(),
    this.branchId = const Value.absent(),
    this.sectionId = const Value.absent(),
    this.admissionNo = const Value.absent(),
    this.fullName = const Value.absent(),
    this.dateOfBirth = const Value.absent(),
    this.gender = const Value.absent(),
    this.status = const Value.absent(),
    this.photoUpdatedAt = const Value.absent(),
    this.medicalNotes = const Value.absent(),
    this.counsellorNotes = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.syncEpoch = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  StudentsCompanion.insert({
    required String id,
    required String branchId,
    this.sectionId = const Value.absent(),
    required String admissionNo,
    required String fullName,
    this.dateOfBirth = const Value.absent(),
    this.gender = const Value.absent(),
    required String status,
    this.photoUpdatedAt = const Value.absent(),
    this.medicalNotes = const Value.absent(),
    this.counsellorNotes = const Value.absent(),
    required String updatedAt,
    required int syncEpoch,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       branchId = Value(branchId),
       admissionNo = Value(admissionNo),
       fullName = Value(fullName),
       status = Value(status),
       updatedAt = Value(updatedAt),
       syncEpoch = Value(syncEpoch);
  static Insertable<LocalStudent> custom({
    Expression<String>? id,
    Expression<String>? branchId,
    Expression<String>? sectionId,
    Expression<String>? admissionNo,
    Expression<String>? fullName,
    Expression<String>? dateOfBirth,
    Expression<String>? gender,
    Expression<String>? status,
    Expression<String>? photoUpdatedAt,
    Expression<String>? medicalNotes,
    Expression<String>? counsellorNotes,
    Expression<String>? updatedAt,
    Expression<int>? syncEpoch,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (branchId != null) 'branch_id': branchId,
      if (sectionId != null) 'section_id': sectionId,
      if (admissionNo != null) 'admission_no': admissionNo,
      if (fullName != null) 'full_name': fullName,
      if (dateOfBirth != null) 'date_of_birth': dateOfBirth,
      if (gender != null) 'gender': gender,
      if (status != null) 'status': status,
      if (photoUpdatedAt != null) 'photo_updated_at': photoUpdatedAt,
      if (medicalNotes != null) 'medical_notes': medicalNotes,
      if (counsellorNotes != null) 'counsellor_notes': counsellorNotes,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (syncEpoch != null) 'sync_epoch': syncEpoch,
      if (rowid != null) 'rowid': rowid,
    });
  }

  StudentsCompanion copyWith({
    Value<String>? id,
    Value<String>? branchId,
    Value<String?>? sectionId,
    Value<String>? admissionNo,
    Value<String>? fullName,
    Value<String?>? dateOfBirth,
    Value<String?>? gender,
    Value<String>? status,
    Value<String?>? photoUpdatedAt,
    Value<String?>? medicalNotes,
    Value<String?>? counsellorNotes,
    Value<String>? updatedAt,
    Value<int>? syncEpoch,
    Value<int>? rowid,
  }) {
    return StudentsCompanion(
      id: id ?? this.id,
      branchId: branchId ?? this.branchId,
      sectionId: sectionId ?? this.sectionId,
      admissionNo: admissionNo ?? this.admissionNo,
      fullName: fullName ?? this.fullName,
      dateOfBirth: dateOfBirth ?? this.dateOfBirth,
      gender: gender ?? this.gender,
      status: status ?? this.status,
      photoUpdatedAt: photoUpdatedAt ?? this.photoUpdatedAt,
      medicalNotes: medicalNotes ?? this.medicalNotes,
      counsellorNotes: counsellorNotes ?? this.counsellorNotes,
      updatedAt: updatedAt ?? this.updatedAt,
      syncEpoch: syncEpoch ?? this.syncEpoch,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (branchId.present) {
      map['branch_id'] = Variable<String>(branchId.value);
    }
    if (sectionId.present) {
      map['section_id'] = Variable<String>(sectionId.value);
    }
    if (admissionNo.present) {
      map['admission_no'] = Variable<String>(admissionNo.value);
    }
    if (fullName.present) {
      map['full_name'] = Variable<String>(fullName.value);
    }
    if (dateOfBirth.present) {
      map['date_of_birth'] = Variable<String>(dateOfBirth.value);
    }
    if (gender.present) {
      map['gender'] = Variable<String>(gender.value);
    }
    if (status.present) {
      map['status'] = Variable<String>(status.value);
    }
    if (photoUpdatedAt.present) {
      map['photo_updated_at'] = Variable<String>(photoUpdatedAt.value);
    }
    if (medicalNotes.present) {
      map['medical_notes'] = Variable<String>(medicalNotes.value);
    }
    if (counsellorNotes.present) {
      map['counsellor_notes'] = Variable<String>(counsellorNotes.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<String>(updatedAt.value);
    }
    if (syncEpoch.present) {
      map['sync_epoch'] = Variable<int>(syncEpoch.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('StudentsCompanion(')
          ..write('id: $id, ')
          ..write('branchId: $branchId, ')
          ..write('sectionId: $sectionId, ')
          ..write('admissionNo: $admissionNo, ')
          ..write('fullName: $fullName, ')
          ..write('dateOfBirth: $dateOfBirth, ')
          ..write('gender: $gender, ')
          ..write('status: $status, ')
          ..write('photoUpdatedAt: $photoUpdatedAt, ')
          ..write('medicalNotes: $medicalNotes, ')
          ..write('counsellorNotes: $counsellorNotes, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $SectionsTable extends Sections
    with TableInfo<$SectionsTable, LocalSection> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $SectionsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _classIdMeta = const VerificationMeta(
    'classId',
  );
  @override
  late final GeneratedColumn<String> classId = GeneratedColumn<String>(
    'class_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _roomMeta = const VerificationMeta('room');
  @override
  late final GeneratedColumn<String> room = GeneratedColumn<String>(
    'room',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _capacityMeta = const VerificationMeta(
    'capacity',
  );
  @override
  late final GeneratedColumn<int> capacity = GeneratedColumn<int>(
    'capacity',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _classTeacherIdMeta = const VerificationMeta(
    'classTeacherId',
  );
  @override
  late final GeneratedColumn<String> classTeacherId = GeneratedColumn<String>(
    'class_teacher_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _activeMeta = const VerificationMeta('active');
  @override
  late final GeneratedColumn<bool> active = GeneratedColumn<bool>(
    'active',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("active" IN (0, 1))',
    ),
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<String> updatedAt = GeneratedColumn<String>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _syncEpochMeta = const VerificationMeta(
    'syncEpoch',
  );
  @override
  late final GeneratedColumn<int> syncEpoch = GeneratedColumn<int>(
    'sync_epoch',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    classId,
    name,
    room,
    capacity,
    classTeacherId,
    active,
    updatedAt,
    syncEpoch,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'sections';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalSection> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('class_id')) {
      context.handle(
        _classIdMeta,
        classId.isAcceptableOrUnknown(data['class_id']!, _classIdMeta),
      );
    } else if (isInserting) {
      context.missing(_classIdMeta);
    }
    if (data.containsKey('name')) {
      context.handle(
        _nameMeta,
        name.isAcceptableOrUnknown(data['name']!, _nameMeta),
      );
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('room')) {
      context.handle(
        _roomMeta,
        room.isAcceptableOrUnknown(data['room']!, _roomMeta),
      );
    }
    if (data.containsKey('capacity')) {
      context.handle(
        _capacityMeta,
        capacity.isAcceptableOrUnknown(data['capacity']!, _capacityMeta),
      );
    }
    if (data.containsKey('class_teacher_id')) {
      context.handle(
        _classTeacherIdMeta,
        classTeacherId.isAcceptableOrUnknown(
          data['class_teacher_id']!,
          _classTeacherIdMeta,
        ),
      );
    }
    if (data.containsKey('active')) {
      context.handle(
        _activeMeta,
        active.isAcceptableOrUnknown(data['active']!, _activeMeta),
      );
    } else if (isInserting) {
      context.missing(_activeMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('sync_epoch')) {
      context.handle(
        _syncEpochMeta,
        syncEpoch.isAcceptableOrUnknown(data['sync_epoch']!, _syncEpochMeta),
      );
    } else if (isInserting) {
      context.missing(_syncEpochMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalSection map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalSection(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      classId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}class_id'],
      )!,
      name: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}name'],
      )!,
      room: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}room'],
      ),
      capacity: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}capacity'],
      ),
      classTeacherId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}class_teacher_id'],
      ),
      active: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}active'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}updated_at'],
      )!,
      syncEpoch: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sync_epoch'],
      )!,
    );
  }

  @override
  $SectionsTable createAlias(String alias) {
    return $SectionsTable(attachedDatabase, alias);
  }
}

class LocalSection extends DataClass implements Insertable<LocalSection> {
  final String id;
  final String classId;
  final String name;
  final String? room;
  final int? capacity;
  final String? classTeacherId;
  final bool active;
  final String updatedAt;
  final int syncEpoch;
  const LocalSection({
    required this.id,
    required this.classId,
    required this.name,
    this.room,
    this.capacity,
    this.classTeacherId,
    required this.active,
    required this.updatedAt,
    required this.syncEpoch,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['class_id'] = Variable<String>(classId);
    map['name'] = Variable<String>(name);
    if (!nullToAbsent || room != null) {
      map['room'] = Variable<String>(room);
    }
    if (!nullToAbsent || capacity != null) {
      map['capacity'] = Variable<int>(capacity);
    }
    if (!nullToAbsent || classTeacherId != null) {
      map['class_teacher_id'] = Variable<String>(classTeacherId);
    }
    map['active'] = Variable<bool>(active);
    map['updated_at'] = Variable<String>(updatedAt);
    map['sync_epoch'] = Variable<int>(syncEpoch);
    return map;
  }

  SectionsCompanion toCompanion(bool nullToAbsent) {
    return SectionsCompanion(
      id: Value(id),
      classId: Value(classId),
      name: Value(name),
      room: room == null && nullToAbsent ? const Value.absent() : Value(room),
      capacity: capacity == null && nullToAbsent
          ? const Value.absent()
          : Value(capacity),
      classTeacherId: classTeacherId == null && nullToAbsent
          ? const Value.absent()
          : Value(classTeacherId),
      active: Value(active),
      updatedAt: Value(updatedAt),
      syncEpoch: Value(syncEpoch),
    );
  }

  factory LocalSection.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalSection(
      id: serializer.fromJson<String>(json['id']),
      classId: serializer.fromJson<String>(json['classId']),
      name: serializer.fromJson<String>(json['name']),
      room: serializer.fromJson<String?>(json['room']),
      capacity: serializer.fromJson<int?>(json['capacity']),
      classTeacherId: serializer.fromJson<String?>(json['classTeacherId']),
      active: serializer.fromJson<bool>(json['active']),
      updatedAt: serializer.fromJson<String>(json['updatedAt']),
      syncEpoch: serializer.fromJson<int>(json['syncEpoch']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'classId': serializer.toJson<String>(classId),
      'name': serializer.toJson<String>(name),
      'room': serializer.toJson<String?>(room),
      'capacity': serializer.toJson<int?>(capacity),
      'classTeacherId': serializer.toJson<String?>(classTeacherId),
      'active': serializer.toJson<bool>(active),
      'updatedAt': serializer.toJson<String>(updatedAt),
      'syncEpoch': serializer.toJson<int>(syncEpoch),
    };
  }

  LocalSection copyWith({
    String? id,
    String? classId,
    String? name,
    Value<String?> room = const Value.absent(),
    Value<int?> capacity = const Value.absent(),
    Value<String?> classTeacherId = const Value.absent(),
    bool? active,
    String? updatedAt,
    int? syncEpoch,
  }) => LocalSection(
    id: id ?? this.id,
    classId: classId ?? this.classId,
    name: name ?? this.name,
    room: room.present ? room.value : this.room,
    capacity: capacity.present ? capacity.value : this.capacity,
    classTeacherId: classTeacherId.present
        ? classTeacherId.value
        : this.classTeacherId,
    active: active ?? this.active,
    updatedAt: updatedAt ?? this.updatedAt,
    syncEpoch: syncEpoch ?? this.syncEpoch,
  );
  LocalSection copyWithCompanion(SectionsCompanion data) {
    return LocalSection(
      id: data.id.present ? data.id.value : this.id,
      classId: data.classId.present ? data.classId.value : this.classId,
      name: data.name.present ? data.name.value : this.name,
      room: data.room.present ? data.room.value : this.room,
      capacity: data.capacity.present ? data.capacity.value : this.capacity,
      classTeacherId: data.classTeacherId.present
          ? data.classTeacherId.value
          : this.classTeacherId,
      active: data.active.present ? data.active.value : this.active,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      syncEpoch: data.syncEpoch.present ? data.syncEpoch.value : this.syncEpoch,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalSection(')
          ..write('id: $id, ')
          ..write('classId: $classId, ')
          ..write('name: $name, ')
          ..write('room: $room, ')
          ..write('capacity: $capacity, ')
          ..write('classTeacherId: $classTeacherId, ')
          ..write('active: $active, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    classId,
    name,
    room,
    capacity,
    classTeacherId,
    active,
    updatedAt,
    syncEpoch,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalSection &&
          other.id == this.id &&
          other.classId == this.classId &&
          other.name == this.name &&
          other.room == this.room &&
          other.capacity == this.capacity &&
          other.classTeacherId == this.classTeacherId &&
          other.active == this.active &&
          other.updatedAt == this.updatedAt &&
          other.syncEpoch == this.syncEpoch);
}

class SectionsCompanion extends UpdateCompanion<LocalSection> {
  final Value<String> id;
  final Value<String> classId;
  final Value<String> name;
  final Value<String?> room;
  final Value<int?> capacity;
  final Value<String?> classTeacherId;
  final Value<bool> active;
  final Value<String> updatedAt;
  final Value<int> syncEpoch;
  final Value<int> rowid;
  const SectionsCompanion({
    this.id = const Value.absent(),
    this.classId = const Value.absent(),
    this.name = const Value.absent(),
    this.room = const Value.absent(),
    this.capacity = const Value.absent(),
    this.classTeacherId = const Value.absent(),
    this.active = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.syncEpoch = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  SectionsCompanion.insert({
    required String id,
    required String classId,
    required String name,
    this.room = const Value.absent(),
    this.capacity = const Value.absent(),
    this.classTeacherId = const Value.absent(),
    required bool active,
    required String updatedAt,
    required int syncEpoch,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       classId = Value(classId),
       name = Value(name),
       active = Value(active),
       updatedAt = Value(updatedAt),
       syncEpoch = Value(syncEpoch);
  static Insertable<LocalSection> custom({
    Expression<String>? id,
    Expression<String>? classId,
    Expression<String>? name,
    Expression<String>? room,
    Expression<int>? capacity,
    Expression<String>? classTeacherId,
    Expression<bool>? active,
    Expression<String>? updatedAt,
    Expression<int>? syncEpoch,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (classId != null) 'class_id': classId,
      if (name != null) 'name': name,
      if (room != null) 'room': room,
      if (capacity != null) 'capacity': capacity,
      if (classTeacherId != null) 'class_teacher_id': classTeacherId,
      if (active != null) 'active': active,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (syncEpoch != null) 'sync_epoch': syncEpoch,
      if (rowid != null) 'rowid': rowid,
    });
  }

  SectionsCompanion copyWith({
    Value<String>? id,
    Value<String>? classId,
    Value<String>? name,
    Value<String?>? room,
    Value<int?>? capacity,
    Value<String?>? classTeacherId,
    Value<bool>? active,
    Value<String>? updatedAt,
    Value<int>? syncEpoch,
    Value<int>? rowid,
  }) {
    return SectionsCompanion(
      id: id ?? this.id,
      classId: classId ?? this.classId,
      name: name ?? this.name,
      room: room ?? this.room,
      capacity: capacity ?? this.capacity,
      classTeacherId: classTeacherId ?? this.classTeacherId,
      active: active ?? this.active,
      updatedAt: updatedAt ?? this.updatedAt,
      syncEpoch: syncEpoch ?? this.syncEpoch,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (classId.present) {
      map['class_id'] = Variable<String>(classId.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (room.present) {
      map['room'] = Variable<String>(room.value);
    }
    if (capacity.present) {
      map['capacity'] = Variable<int>(capacity.value);
    }
    if (classTeacherId.present) {
      map['class_teacher_id'] = Variable<String>(classTeacherId.value);
    }
    if (active.present) {
      map['active'] = Variable<bool>(active.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<String>(updatedAt.value);
    }
    if (syncEpoch.present) {
      map['sync_epoch'] = Variable<int>(syncEpoch.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('SectionsCompanion(')
          ..write('id: $id, ')
          ..write('classId: $classId, ')
          ..write('name: $name, ')
          ..write('room: $room, ')
          ..write('capacity: $capacity, ')
          ..write('classTeacherId: $classTeacherId, ')
          ..write('active: $active, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $SchoolClassesTable extends SchoolClasses
    with TableInfo<$SchoolClassesTable, LocalClass> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $SchoolClassesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _branchIdMeta = const VerificationMeta(
    'branchId',
  );
  @override
  late final GeneratedColumn<String> branchId = GeneratedColumn<String>(
    'branch_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _academicYearMeta = const VerificationMeta(
    'academicYear',
  );
  @override
  late final GeneratedColumn<String> academicYear = GeneratedColumn<String>(
    'academic_year',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _ordinalMeta = const VerificationMeta(
    'ordinal',
  );
  @override
  late final GeneratedColumn<int> ordinal = GeneratedColumn<int>(
    'ordinal',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _activeMeta = const VerificationMeta('active');
  @override
  late final GeneratedColumn<bool> active = GeneratedColumn<bool>(
    'active',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("active" IN (0, 1))',
    ),
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<String> updatedAt = GeneratedColumn<String>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _syncEpochMeta = const VerificationMeta(
    'syncEpoch',
  );
  @override
  late final GeneratedColumn<int> syncEpoch = GeneratedColumn<int>(
    'sync_epoch',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    branchId,
    academicYear,
    name,
    ordinal,
    active,
    updatedAt,
    syncEpoch,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'classes';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalClass> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('branch_id')) {
      context.handle(
        _branchIdMeta,
        branchId.isAcceptableOrUnknown(data['branch_id']!, _branchIdMeta),
      );
    } else if (isInserting) {
      context.missing(_branchIdMeta);
    }
    if (data.containsKey('academic_year')) {
      context.handle(
        _academicYearMeta,
        academicYear.isAcceptableOrUnknown(
          data['academic_year']!,
          _academicYearMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_academicYearMeta);
    }
    if (data.containsKey('name')) {
      context.handle(
        _nameMeta,
        name.isAcceptableOrUnknown(data['name']!, _nameMeta),
      );
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('ordinal')) {
      context.handle(
        _ordinalMeta,
        ordinal.isAcceptableOrUnknown(data['ordinal']!, _ordinalMeta),
      );
    } else if (isInserting) {
      context.missing(_ordinalMeta);
    }
    if (data.containsKey('active')) {
      context.handle(
        _activeMeta,
        active.isAcceptableOrUnknown(data['active']!, _activeMeta),
      );
    } else if (isInserting) {
      context.missing(_activeMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('sync_epoch')) {
      context.handle(
        _syncEpochMeta,
        syncEpoch.isAcceptableOrUnknown(data['sync_epoch']!, _syncEpochMeta),
      );
    } else if (isInserting) {
      context.missing(_syncEpochMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalClass map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalClass(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      branchId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}branch_id'],
      )!,
      academicYear: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}academic_year'],
      )!,
      name: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}name'],
      )!,
      ordinal: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}ordinal'],
      )!,
      active: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}active'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}updated_at'],
      )!,
      syncEpoch: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sync_epoch'],
      )!,
    );
  }

  @override
  $SchoolClassesTable createAlias(String alias) {
    return $SchoolClassesTable(attachedDatabase, alias);
  }
}

class LocalClass extends DataClass implements Insertable<LocalClass> {
  final String id;
  final String branchId;
  final String academicYear;
  final String name;
  final int ordinal;
  final bool active;
  final String updatedAt;
  final int syncEpoch;
  const LocalClass({
    required this.id,
    required this.branchId,
    required this.academicYear,
    required this.name,
    required this.ordinal,
    required this.active,
    required this.updatedAt,
    required this.syncEpoch,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['branch_id'] = Variable<String>(branchId);
    map['academic_year'] = Variable<String>(academicYear);
    map['name'] = Variable<String>(name);
    map['ordinal'] = Variable<int>(ordinal);
    map['active'] = Variable<bool>(active);
    map['updated_at'] = Variable<String>(updatedAt);
    map['sync_epoch'] = Variable<int>(syncEpoch);
    return map;
  }

  SchoolClassesCompanion toCompanion(bool nullToAbsent) {
    return SchoolClassesCompanion(
      id: Value(id),
      branchId: Value(branchId),
      academicYear: Value(academicYear),
      name: Value(name),
      ordinal: Value(ordinal),
      active: Value(active),
      updatedAt: Value(updatedAt),
      syncEpoch: Value(syncEpoch),
    );
  }

  factory LocalClass.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalClass(
      id: serializer.fromJson<String>(json['id']),
      branchId: serializer.fromJson<String>(json['branchId']),
      academicYear: serializer.fromJson<String>(json['academicYear']),
      name: serializer.fromJson<String>(json['name']),
      ordinal: serializer.fromJson<int>(json['ordinal']),
      active: serializer.fromJson<bool>(json['active']),
      updatedAt: serializer.fromJson<String>(json['updatedAt']),
      syncEpoch: serializer.fromJson<int>(json['syncEpoch']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'branchId': serializer.toJson<String>(branchId),
      'academicYear': serializer.toJson<String>(academicYear),
      'name': serializer.toJson<String>(name),
      'ordinal': serializer.toJson<int>(ordinal),
      'active': serializer.toJson<bool>(active),
      'updatedAt': serializer.toJson<String>(updatedAt),
      'syncEpoch': serializer.toJson<int>(syncEpoch),
    };
  }

  LocalClass copyWith({
    String? id,
    String? branchId,
    String? academicYear,
    String? name,
    int? ordinal,
    bool? active,
    String? updatedAt,
    int? syncEpoch,
  }) => LocalClass(
    id: id ?? this.id,
    branchId: branchId ?? this.branchId,
    academicYear: academicYear ?? this.academicYear,
    name: name ?? this.name,
    ordinal: ordinal ?? this.ordinal,
    active: active ?? this.active,
    updatedAt: updatedAt ?? this.updatedAt,
    syncEpoch: syncEpoch ?? this.syncEpoch,
  );
  LocalClass copyWithCompanion(SchoolClassesCompanion data) {
    return LocalClass(
      id: data.id.present ? data.id.value : this.id,
      branchId: data.branchId.present ? data.branchId.value : this.branchId,
      academicYear: data.academicYear.present
          ? data.academicYear.value
          : this.academicYear,
      name: data.name.present ? data.name.value : this.name,
      ordinal: data.ordinal.present ? data.ordinal.value : this.ordinal,
      active: data.active.present ? data.active.value : this.active,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      syncEpoch: data.syncEpoch.present ? data.syncEpoch.value : this.syncEpoch,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalClass(')
          ..write('id: $id, ')
          ..write('branchId: $branchId, ')
          ..write('academicYear: $academicYear, ')
          ..write('name: $name, ')
          ..write('ordinal: $ordinal, ')
          ..write('active: $active, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    branchId,
    academicYear,
    name,
    ordinal,
    active,
    updatedAt,
    syncEpoch,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalClass &&
          other.id == this.id &&
          other.branchId == this.branchId &&
          other.academicYear == this.academicYear &&
          other.name == this.name &&
          other.ordinal == this.ordinal &&
          other.active == this.active &&
          other.updatedAt == this.updatedAt &&
          other.syncEpoch == this.syncEpoch);
}

class SchoolClassesCompanion extends UpdateCompanion<LocalClass> {
  final Value<String> id;
  final Value<String> branchId;
  final Value<String> academicYear;
  final Value<String> name;
  final Value<int> ordinal;
  final Value<bool> active;
  final Value<String> updatedAt;
  final Value<int> syncEpoch;
  final Value<int> rowid;
  const SchoolClassesCompanion({
    this.id = const Value.absent(),
    this.branchId = const Value.absent(),
    this.academicYear = const Value.absent(),
    this.name = const Value.absent(),
    this.ordinal = const Value.absent(),
    this.active = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.syncEpoch = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  SchoolClassesCompanion.insert({
    required String id,
    required String branchId,
    required String academicYear,
    required String name,
    required int ordinal,
    required bool active,
    required String updatedAt,
    required int syncEpoch,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       branchId = Value(branchId),
       academicYear = Value(academicYear),
       name = Value(name),
       ordinal = Value(ordinal),
       active = Value(active),
       updatedAt = Value(updatedAt),
       syncEpoch = Value(syncEpoch);
  static Insertable<LocalClass> custom({
    Expression<String>? id,
    Expression<String>? branchId,
    Expression<String>? academicYear,
    Expression<String>? name,
    Expression<int>? ordinal,
    Expression<bool>? active,
    Expression<String>? updatedAt,
    Expression<int>? syncEpoch,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (branchId != null) 'branch_id': branchId,
      if (academicYear != null) 'academic_year': academicYear,
      if (name != null) 'name': name,
      if (ordinal != null) 'ordinal': ordinal,
      if (active != null) 'active': active,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (syncEpoch != null) 'sync_epoch': syncEpoch,
      if (rowid != null) 'rowid': rowid,
    });
  }

  SchoolClassesCompanion copyWith({
    Value<String>? id,
    Value<String>? branchId,
    Value<String>? academicYear,
    Value<String>? name,
    Value<int>? ordinal,
    Value<bool>? active,
    Value<String>? updatedAt,
    Value<int>? syncEpoch,
    Value<int>? rowid,
  }) {
    return SchoolClassesCompanion(
      id: id ?? this.id,
      branchId: branchId ?? this.branchId,
      academicYear: academicYear ?? this.academicYear,
      name: name ?? this.name,
      ordinal: ordinal ?? this.ordinal,
      active: active ?? this.active,
      updatedAt: updatedAt ?? this.updatedAt,
      syncEpoch: syncEpoch ?? this.syncEpoch,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (branchId.present) {
      map['branch_id'] = Variable<String>(branchId.value);
    }
    if (academicYear.present) {
      map['academic_year'] = Variable<String>(academicYear.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (ordinal.present) {
      map['ordinal'] = Variable<int>(ordinal.value);
    }
    if (active.present) {
      map['active'] = Variable<bool>(active.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<String>(updatedAt.value);
    }
    if (syncEpoch.present) {
      map['sync_epoch'] = Variable<int>(syncEpoch.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('SchoolClassesCompanion(')
          ..write('id: $id, ')
          ..write('branchId: $branchId, ')
          ..write('academicYear: $academicYear, ')
          ..write('name: $name, ')
          ..write('ordinal: $ordinal, ')
          ..write('active: $active, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $AttendanceMarksTable extends AttendanceMarks
    with TableInfo<$AttendanceMarksTable, LocalAttendanceMark> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $AttendanceMarksTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _studentIdMeta = const VerificationMeta(
    'studentId',
  );
  @override
  late final GeneratedColumn<String> studentId = GeneratedColumn<String>(
    'student_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _attendanceDateMeta = const VerificationMeta(
    'attendanceDate',
  );
  @override
  late final GeneratedColumn<String> attendanceDate = GeneratedColumn<String>(
    'attendance_date',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _periodIdMeta = const VerificationMeta(
    'periodId',
  );
  @override
  late final GeneratedColumn<String> periodId = GeneratedColumn<String>(
    'period_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _stateMeta = const VerificationMeta('state');
  @override
  late final GeneratedColumn<String> state = GeneratedColumn<String>(
    'state',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sourceMeta = const VerificationMeta('source');
  @override
  late final GeneratedColumn<String> source = GeneratedColumn<String>(
    'source',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _noteMeta = const VerificationMeta('note');
  @override
  late final GeneratedColumn<String> note = GeneratedColumn<String>(
    'note',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<String> updatedAt = GeneratedColumn<String>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _syncEpochMeta = const VerificationMeta(
    'syncEpoch',
  );
  @override
  late final GeneratedColumn<int> syncEpoch = GeneratedColumn<int>(
    'sync_epoch',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    studentId,
    attendanceDate,
    periodId,
    state,
    source,
    note,
    updatedAt,
    syncEpoch,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'attendance_marks';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalAttendanceMark> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('student_id')) {
      context.handle(
        _studentIdMeta,
        studentId.isAcceptableOrUnknown(data['student_id']!, _studentIdMeta),
      );
    } else if (isInserting) {
      context.missing(_studentIdMeta);
    }
    if (data.containsKey('attendance_date')) {
      context.handle(
        _attendanceDateMeta,
        attendanceDate.isAcceptableOrUnknown(
          data['attendance_date']!,
          _attendanceDateMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_attendanceDateMeta);
    }
    if (data.containsKey('period_id')) {
      context.handle(
        _periodIdMeta,
        periodId.isAcceptableOrUnknown(data['period_id']!, _periodIdMeta),
      );
    }
    if (data.containsKey('state')) {
      context.handle(
        _stateMeta,
        state.isAcceptableOrUnknown(data['state']!, _stateMeta),
      );
    } else if (isInserting) {
      context.missing(_stateMeta);
    }
    if (data.containsKey('source')) {
      context.handle(
        _sourceMeta,
        source.isAcceptableOrUnknown(data['source']!, _sourceMeta),
      );
    } else if (isInserting) {
      context.missing(_sourceMeta);
    }
    if (data.containsKey('note')) {
      context.handle(
        _noteMeta,
        note.isAcceptableOrUnknown(data['note']!, _noteMeta),
      );
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('sync_epoch')) {
      context.handle(
        _syncEpochMeta,
        syncEpoch.isAcceptableOrUnknown(data['sync_epoch']!, _syncEpochMeta),
      );
    } else if (isInserting) {
      context.missing(_syncEpochMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalAttendanceMark map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalAttendanceMark(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      studentId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}student_id'],
      )!,
      attendanceDate: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}attendance_date'],
      )!,
      periodId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}period_id'],
      ),
      state: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}state'],
      )!,
      source: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}source'],
      )!,
      note: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}note'],
      ),
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}updated_at'],
      )!,
      syncEpoch: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sync_epoch'],
      )!,
    );
  }

  @override
  $AttendanceMarksTable createAlias(String alias) {
    return $AttendanceMarksTable(attachedDatabase, alias);
  }
}

class LocalAttendanceMark extends DataClass
    implements Insertable<LocalAttendanceMark> {
  final String id;
  final String studentId;

  /// `yyyy-mm-dd`: the day the register is for.
  final String attendanceDate;
  final String? periodId;

  /// present, absent or late.
  final String state;

  /// teacher, rfid or bus.
  final String source;
  final String? note;
  final String updatedAt;
  final int syncEpoch;
  const LocalAttendanceMark({
    required this.id,
    required this.studentId,
    required this.attendanceDate,
    this.periodId,
    required this.state,
    required this.source,
    this.note,
    required this.updatedAt,
    required this.syncEpoch,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['student_id'] = Variable<String>(studentId);
    map['attendance_date'] = Variable<String>(attendanceDate);
    if (!nullToAbsent || periodId != null) {
      map['period_id'] = Variable<String>(periodId);
    }
    map['state'] = Variable<String>(state);
    map['source'] = Variable<String>(source);
    if (!nullToAbsent || note != null) {
      map['note'] = Variable<String>(note);
    }
    map['updated_at'] = Variable<String>(updatedAt);
    map['sync_epoch'] = Variable<int>(syncEpoch);
    return map;
  }

  AttendanceMarksCompanion toCompanion(bool nullToAbsent) {
    return AttendanceMarksCompanion(
      id: Value(id),
      studentId: Value(studentId),
      attendanceDate: Value(attendanceDate),
      periodId: periodId == null && nullToAbsent
          ? const Value.absent()
          : Value(periodId),
      state: Value(state),
      source: Value(source),
      note: note == null && nullToAbsent ? const Value.absent() : Value(note),
      updatedAt: Value(updatedAt),
      syncEpoch: Value(syncEpoch),
    );
  }

  factory LocalAttendanceMark.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalAttendanceMark(
      id: serializer.fromJson<String>(json['id']),
      studentId: serializer.fromJson<String>(json['studentId']),
      attendanceDate: serializer.fromJson<String>(json['attendanceDate']),
      periodId: serializer.fromJson<String?>(json['periodId']),
      state: serializer.fromJson<String>(json['state']),
      source: serializer.fromJson<String>(json['source']),
      note: serializer.fromJson<String?>(json['note']),
      updatedAt: serializer.fromJson<String>(json['updatedAt']),
      syncEpoch: serializer.fromJson<int>(json['syncEpoch']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'studentId': serializer.toJson<String>(studentId),
      'attendanceDate': serializer.toJson<String>(attendanceDate),
      'periodId': serializer.toJson<String?>(periodId),
      'state': serializer.toJson<String>(state),
      'source': serializer.toJson<String>(source),
      'note': serializer.toJson<String?>(note),
      'updatedAt': serializer.toJson<String>(updatedAt),
      'syncEpoch': serializer.toJson<int>(syncEpoch),
    };
  }

  LocalAttendanceMark copyWith({
    String? id,
    String? studentId,
    String? attendanceDate,
    Value<String?> periodId = const Value.absent(),
    String? state,
    String? source,
    Value<String?> note = const Value.absent(),
    String? updatedAt,
    int? syncEpoch,
  }) => LocalAttendanceMark(
    id: id ?? this.id,
    studentId: studentId ?? this.studentId,
    attendanceDate: attendanceDate ?? this.attendanceDate,
    periodId: periodId.present ? periodId.value : this.periodId,
    state: state ?? this.state,
    source: source ?? this.source,
    note: note.present ? note.value : this.note,
    updatedAt: updatedAt ?? this.updatedAt,
    syncEpoch: syncEpoch ?? this.syncEpoch,
  );
  LocalAttendanceMark copyWithCompanion(AttendanceMarksCompanion data) {
    return LocalAttendanceMark(
      id: data.id.present ? data.id.value : this.id,
      studentId: data.studentId.present ? data.studentId.value : this.studentId,
      attendanceDate: data.attendanceDate.present
          ? data.attendanceDate.value
          : this.attendanceDate,
      periodId: data.periodId.present ? data.periodId.value : this.periodId,
      state: data.state.present ? data.state.value : this.state,
      source: data.source.present ? data.source.value : this.source,
      note: data.note.present ? data.note.value : this.note,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      syncEpoch: data.syncEpoch.present ? data.syncEpoch.value : this.syncEpoch,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalAttendanceMark(')
          ..write('id: $id, ')
          ..write('studentId: $studentId, ')
          ..write('attendanceDate: $attendanceDate, ')
          ..write('periodId: $periodId, ')
          ..write('state: $state, ')
          ..write('source: $source, ')
          ..write('note: $note, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    studentId,
    attendanceDate,
    periodId,
    state,
    source,
    note,
    updatedAt,
    syncEpoch,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalAttendanceMark &&
          other.id == this.id &&
          other.studentId == this.studentId &&
          other.attendanceDate == this.attendanceDate &&
          other.periodId == this.periodId &&
          other.state == this.state &&
          other.source == this.source &&
          other.note == this.note &&
          other.updatedAt == this.updatedAt &&
          other.syncEpoch == this.syncEpoch);
}

class AttendanceMarksCompanion extends UpdateCompanion<LocalAttendanceMark> {
  final Value<String> id;
  final Value<String> studentId;
  final Value<String> attendanceDate;
  final Value<String?> periodId;
  final Value<String> state;
  final Value<String> source;
  final Value<String?> note;
  final Value<String> updatedAt;
  final Value<int> syncEpoch;
  final Value<int> rowid;
  const AttendanceMarksCompanion({
    this.id = const Value.absent(),
    this.studentId = const Value.absent(),
    this.attendanceDate = const Value.absent(),
    this.periodId = const Value.absent(),
    this.state = const Value.absent(),
    this.source = const Value.absent(),
    this.note = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.syncEpoch = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  AttendanceMarksCompanion.insert({
    required String id,
    required String studentId,
    required String attendanceDate,
    this.periodId = const Value.absent(),
    required String state,
    required String source,
    this.note = const Value.absent(),
    required String updatedAt,
    required int syncEpoch,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       studentId = Value(studentId),
       attendanceDate = Value(attendanceDate),
       state = Value(state),
       source = Value(source),
       updatedAt = Value(updatedAt),
       syncEpoch = Value(syncEpoch);
  static Insertable<LocalAttendanceMark> custom({
    Expression<String>? id,
    Expression<String>? studentId,
    Expression<String>? attendanceDate,
    Expression<String>? periodId,
    Expression<String>? state,
    Expression<String>? source,
    Expression<String>? note,
    Expression<String>? updatedAt,
    Expression<int>? syncEpoch,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (studentId != null) 'student_id': studentId,
      if (attendanceDate != null) 'attendance_date': attendanceDate,
      if (periodId != null) 'period_id': periodId,
      if (state != null) 'state': state,
      if (source != null) 'source': source,
      if (note != null) 'note': note,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (syncEpoch != null) 'sync_epoch': syncEpoch,
      if (rowid != null) 'rowid': rowid,
    });
  }

  AttendanceMarksCompanion copyWith({
    Value<String>? id,
    Value<String>? studentId,
    Value<String>? attendanceDate,
    Value<String?>? periodId,
    Value<String>? state,
    Value<String>? source,
    Value<String?>? note,
    Value<String>? updatedAt,
    Value<int>? syncEpoch,
    Value<int>? rowid,
  }) {
    return AttendanceMarksCompanion(
      id: id ?? this.id,
      studentId: studentId ?? this.studentId,
      attendanceDate: attendanceDate ?? this.attendanceDate,
      periodId: periodId ?? this.periodId,
      state: state ?? this.state,
      source: source ?? this.source,
      note: note ?? this.note,
      updatedAt: updatedAt ?? this.updatedAt,
      syncEpoch: syncEpoch ?? this.syncEpoch,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (studentId.present) {
      map['student_id'] = Variable<String>(studentId.value);
    }
    if (attendanceDate.present) {
      map['attendance_date'] = Variable<String>(attendanceDate.value);
    }
    if (periodId.present) {
      map['period_id'] = Variable<String>(periodId.value);
    }
    if (state.present) {
      map['state'] = Variable<String>(state.value);
    }
    if (source.present) {
      map['source'] = Variable<String>(source.value);
    }
    if (note.present) {
      map['note'] = Variable<String>(note.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<String>(updatedAt.value);
    }
    if (syncEpoch.present) {
      map['sync_epoch'] = Variable<int>(syncEpoch.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('AttendanceMarksCompanion(')
          ..write('id: $id, ')
          ..write('studentId: $studentId, ')
          ..write('attendanceDate: $attendanceDate, ')
          ..write('periodId: $periodId, ')
          ..write('state: $state, ')
          ..write('source: $source, ')
          ..write('note: $note, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $TimetableEntriesTable extends TimetableEntries
    with TableInfo<$TimetableEntriesTable, LocalTimetableEntry> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $TimetableEntriesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _branchIdMeta = const VerificationMeta(
    'branchId',
  );
  @override
  late final GeneratedColumn<String> branchId = GeneratedColumn<String>(
    'branch_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sectionIdMeta = const VerificationMeta(
    'sectionId',
  );
  @override
  late final GeneratedColumn<String> sectionId = GeneratedColumn<String>(
    'section_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _periodIdMeta = const VerificationMeta(
    'periodId',
  );
  @override
  late final GeneratedColumn<String> periodId = GeneratedColumn<String>(
    'period_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _dayOfWeekMeta = const VerificationMeta(
    'dayOfWeek',
  );
  @override
  late final GeneratedColumn<int> dayOfWeek = GeneratedColumn<int>(
    'day_of_week',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _subjectIdMeta = const VerificationMeta(
    'subjectId',
  );
  @override
  late final GeneratedColumn<String> subjectId = GeneratedColumn<String>(
    'subject_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _teacherStaffIdMeta = const VerificationMeta(
    'teacherStaffId',
  );
  @override
  late final GeneratedColumn<String> teacherStaffId = GeneratedColumn<String>(
    'teacher_staff_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _roomMeta = const VerificationMeta('room');
  @override
  late final GeneratedColumn<String> room = GeneratedColumn<String>(
    'room',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<String> updatedAt = GeneratedColumn<String>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _syncEpochMeta = const VerificationMeta(
    'syncEpoch',
  );
  @override
  late final GeneratedColumn<int> syncEpoch = GeneratedColumn<int>(
    'sync_epoch',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    branchId,
    sectionId,
    periodId,
    dayOfWeek,
    subjectId,
    teacherStaffId,
    room,
    updatedAt,
    syncEpoch,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'timetable_entries';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalTimetableEntry> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('branch_id')) {
      context.handle(
        _branchIdMeta,
        branchId.isAcceptableOrUnknown(data['branch_id']!, _branchIdMeta),
      );
    } else if (isInserting) {
      context.missing(_branchIdMeta);
    }
    if (data.containsKey('section_id')) {
      context.handle(
        _sectionIdMeta,
        sectionId.isAcceptableOrUnknown(data['section_id']!, _sectionIdMeta),
      );
    } else if (isInserting) {
      context.missing(_sectionIdMeta);
    }
    if (data.containsKey('period_id')) {
      context.handle(
        _periodIdMeta,
        periodId.isAcceptableOrUnknown(data['period_id']!, _periodIdMeta),
      );
    } else if (isInserting) {
      context.missing(_periodIdMeta);
    }
    if (data.containsKey('day_of_week')) {
      context.handle(
        _dayOfWeekMeta,
        dayOfWeek.isAcceptableOrUnknown(data['day_of_week']!, _dayOfWeekMeta),
      );
    } else if (isInserting) {
      context.missing(_dayOfWeekMeta);
    }
    if (data.containsKey('subject_id')) {
      context.handle(
        _subjectIdMeta,
        subjectId.isAcceptableOrUnknown(data['subject_id']!, _subjectIdMeta),
      );
    }
    if (data.containsKey('teacher_staff_id')) {
      context.handle(
        _teacherStaffIdMeta,
        teacherStaffId.isAcceptableOrUnknown(
          data['teacher_staff_id']!,
          _teacherStaffIdMeta,
        ),
      );
    }
    if (data.containsKey('room')) {
      context.handle(
        _roomMeta,
        room.isAcceptableOrUnknown(data['room']!, _roomMeta),
      );
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('sync_epoch')) {
      context.handle(
        _syncEpochMeta,
        syncEpoch.isAcceptableOrUnknown(data['sync_epoch']!, _syncEpochMeta),
      );
    } else if (isInserting) {
      context.missing(_syncEpochMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalTimetableEntry map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalTimetableEntry(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      branchId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}branch_id'],
      )!,
      sectionId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}section_id'],
      )!,
      periodId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}period_id'],
      )!,
      dayOfWeek: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}day_of_week'],
      )!,
      subjectId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}subject_id'],
      ),
      teacherStaffId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}teacher_staff_id'],
      ),
      room: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}room'],
      ),
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}updated_at'],
      )!,
      syncEpoch: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sync_epoch'],
      )!,
    );
  }

  @override
  $TimetableEntriesTable createAlias(String alias) {
    return $TimetableEntriesTable(attachedDatabase, alias);
  }
}

class LocalTimetableEntry extends DataClass
    implements Insertable<LocalTimetableEntry> {
  final String id;
  final String branchId;
  final String sectionId;
  final String periodId;

  /// ISO: Monday is 1.
  final int dayOfWeek;
  final String? subjectId;
  final String? teacherStaffId;
  final String? room;
  final String updatedAt;
  final int syncEpoch;
  const LocalTimetableEntry({
    required this.id,
    required this.branchId,
    required this.sectionId,
    required this.periodId,
    required this.dayOfWeek,
    this.subjectId,
    this.teacherStaffId,
    this.room,
    required this.updatedAt,
    required this.syncEpoch,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['branch_id'] = Variable<String>(branchId);
    map['section_id'] = Variable<String>(sectionId);
    map['period_id'] = Variable<String>(periodId);
    map['day_of_week'] = Variable<int>(dayOfWeek);
    if (!nullToAbsent || subjectId != null) {
      map['subject_id'] = Variable<String>(subjectId);
    }
    if (!nullToAbsent || teacherStaffId != null) {
      map['teacher_staff_id'] = Variable<String>(teacherStaffId);
    }
    if (!nullToAbsent || room != null) {
      map['room'] = Variable<String>(room);
    }
    map['updated_at'] = Variable<String>(updatedAt);
    map['sync_epoch'] = Variable<int>(syncEpoch);
    return map;
  }

  TimetableEntriesCompanion toCompanion(bool nullToAbsent) {
    return TimetableEntriesCompanion(
      id: Value(id),
      branchId: Value(branchId),
      sectionId: Value(sectionId),
      periodId: Value(periodId),
      dayOfWeek: Value(dayOfWeek),
      subjectId: subjectId == null && nullToAbsent
          ? const Value.absent()
          : Value(subjectId),
      teacherStaffId: teacherStaffId == null && nullToAbsent
          ? const Value.absent()
          : Value(teacherStaffId),
      room: room == null && nullToAbsent ? const Value.absent() : Value(room),
      updatedAt: Value(updatedAt),
      syncEpoch: Value(syncEpoch),
    );
  }

  factory LocalTimetableEntry.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalTimetableEntry(
      id: serializer.fromJson<String>(json['id']),
      branchId: serializer.fromJson<String>(json['branchId']),
      sectionId: serializer.fromJson<String>(json['sectionId']),
      periodId: serializer.fromJson<String>(json['periodId']),
      dayOfWeek: serializer.fromJson<int>(json['dayOfWeek']),
      subjectId: serializer.fromJson<String?>(json['subjectId']),
      teacherStaffId: serializer.fromJson<String?>(json['teacherStaffId']),
      room: serializer.fromJson<String?>(json['room']),
      updatedAt: serializer.fromJson<String>(json['updatedAt']),
      syncEpoch: serializer.fromJson<int>(json['syncEpoch']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'branchId': serializer.toJson<String>(branchId),
      'sectionId': serializer.toJson<String>(sectionId),
      'periodId': serializer.toJson<String>(periodId),
      'dayOfWeek': serializer.toJson<int>(dayOfWeek),
      'subjectId': serializer.toJson<String?>(subjectId),
      'teacherStaffId': serializer.toJson<String?>(teacherStaffId),
      'room': serializer.toJson<String?>(room),
      'updatedAt': serializer.toJson<String>(updatedAt),
      'syncEpoch': serializer.toJson<int>(syncEpoch),
    };
  }

  LocalTimetableEntry copyWith({
    String? id,
    String? branchId,
    String? sectionId,
    String? periodId,
    int? dayOfWeek,
    Value<String?> subjectId = const Value.absent(),
    Value<String?> teacherStaffId = const Value.absent(),
    Value<String?> room = const Value.absent(),
    String? updatedAt,
    int? syncEpoch,
  }) => LocalTimetableEntry(
    id: id ?? this.id,
    branchId: branchId ?? this.branchId,
    sectionId: sectionId ?? this.sectionId,
    periodId: periodId ?? this.periodId,
    dayOfWeek: dayOfWeek ?? this.dayOfWeek,
    subjectId: subjectId.present ? subjectId.value : this.subjectId,
    teacherStaffId: teacherStaffId.present
        ? teacherStaffId.value
        : this.teacherStaffId,
    room: room.present ? room.value : this.room,
    updatedAt: updatedAt ?? this.updatedAt,
    syncEpoch: syncEpoch ?? this.syncEpoch,
  );
  LocalTimetableEntry copyWithCompanion(TimetableEntriesCompanion data) {
    return LocalTimetableEntry(
      id: data.id.present ? data.id.value : this.id,
      branchId: data.branchId.present ? data.branchId.value : this.branchId,
      sectionId: data.sectionId.present ? data.sectionId.value : this.sectionId,
      periodId: data.periodId.present ? data.periodId.value : this.periodId,
      dayOfWeek: data.dayOfWeek.present ? data.dayOfWeek.value : this.dayOfWeek,
      subjectId: data.subjectId.present ? data.subjectId.value : this.subjectId,
      teacherStaffId: data.teacherStaffId.present
          ? data.teacherStaffId.value
          : this.teacherStaffId,
      room: data.room.present ? data.room.value : this.room,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      syncEpoch: data.syncEpoch.present ? data.syncEpoch.value : this.syncEpoch,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalTimetableEntry(')
          ..write('id: $id, ')
          ..write('branchId: $branchId, ')
          ..write('sectionId: $sectionId, ')
          ..write('periodId: $periodId, ')
          ..write('dayOfWeek: $dayOfWeek, ')
          ..write('subjectId: $subjectId, ')
          ..write('teacherStaffId: $teacherStaffId, ')
          ..write('room: $room, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    branchId,
    sectionId,
    periodId,
    dayOfWeek,
    subjectId,
    teacherStaffId,
    room,
    updatedAt,
    syncEpoch,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalTimetableEntry &&
          other.id == this.id &&
          other.branchId == this.branchId &&
          other.sectionId == this.sectionId &&
          other.periodId == this.periodId &&
          other.dayOfWeek == this.dayOfWeek &&
          other.subjectId == this.subjectId &&
          other.teacherStaffId == this.teacherStaffId &&
          other.room == this.room &&
          other.updatedAt == this.updatedAt &&
          other.syncEpoch == this.syncEpoch);
}

class TimetableEntriesCompanion extends UpdateCompanion<LocalTimetableEntry> {
  final Value<String> id;
  final Value<String> branchId;
  final Value<String> sectionId;
  final Value<String> periodId;
  final Value<int> dayOfWeek;
  final Value<String?> subjectId;
  final Value<String?> teacherStaffId;
  final Value<String?> room;
  final Value<String> updatedAt;
  final Value<int> syncEpoch;
  final Value<int> rowid;
  const TimetableEntriesCompanion({
    this.id = const Value.absent(),
    this.branchId = const Value.absent(),
    this.sectionId = const Value.absent(),
    this.periodId = const Value.absent(),
    this.dayOfWeek = const Value.absent(),
    this.subjectId = const Value.absent(),
    this.teacherStaffId = const Value.absent(),
    this.room = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.syncEpoch = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  TimetableEntriesCompanion.insert({
    required String id,
    required String branchId,
    required String sectionId,
    required String periodId,
    required int dayOfWeek,
    this.subjectId = const Value.absent(),
    this.teacherStaffId = const Value.absent(),
    this.room = const Value.absent(),
    required String updatedAt,
    required int syncEpoch,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       branchId = Value(branchId),
       sectionId = Value(sectionId),
       periodId = Value(periodId),
       dayOfWeek = Value(dayOfWeek),
       updatedAt = Value(updatedAt),
       syncEpoch = Value(syncEpoch);
  static Insertable<LocalTimetableEntry> custom({
    Expression<String>? id,
    Expression<String>? branchId,
    Expression<String>? sectionId,
    Expression<String>? periodId,
    Expression<int>? dayOfWeek,
    Expression<String>? subjectId,
    Expression<String>? teacherStaffId,
    Expression<String>? room,
    Expression<String>? updatedAt,
    Expression<int>? syncEpoch,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (branchId != null) 'branch_id': branchId,
      if (sectionId != null) 'section_id': sectionId,
      if (periodId != null) 'period_id': periodId,
      if (dayOfWeek != null) 'day_of_week': dayOfWeek,
      if (subjectId != null) 'subject_id': subjectId,
      if (teacherStaffId != null) 'teacher_staff_id': teacherStaffId,
      if (room != null) 'room': room,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (syncEpoch != null) 'sync_epoch': syncEpoch,
      if (rowid != null) 'rowid': rowid,
    });
  }

  TimetableEntriesCompanion copyWith({
    Value<String>? id,
    Value<String>? branchId,
    Value<String>? sectionId,
    Value<String>? periodId,
    Value<int>? dayOfWeek,
    Value<String?>? subjectId,
    Value<String?>? teacherStaffId,
    Value<String?>? room,
    Value<String>? updatedAt,
    Value<int>? syncEpoch,
    Value<int>? rowid,
  }) {
    return TimetableEntriesCompanion(
      id: id ?? this.id,
      branchId: branchId ?? this.branchId,
      sectionId: sectionId ?? this.sectionId,
      periodId: periodId ?? this.periodId,
      dayOfWeek: dayOfWeek ?? this.dayOfWeek,
      subjectId: subjectId ?? this.subjectId,
      teacherStaffId: teacherStaffId ?? this.teacherStaffId,
      room: room ?? this.room,
      updatedAt: updatedAt ?? this.updatedAt,
      syncEpoch: syncEpoch ?? this.syncEpoch,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (branchId.present) {
      map['branch_id'] = Variable<String>(branchId.value);
    }
    if (sectionId.present) {
      map['section_id'] = Variable<String>(sectionId.value);
    }
    if (periodId.present) {
      map['period_id'] = Variable<String>(periodId.value);
    }
    if (dayOfWeek.present) {
      map['day_of_week'] = Variable<int>(dayOfWeek.value);
    }
    if (subjectId.present) {
      map['subject_id'] = Variable<String>(subjectId.value);
    }
    if (teacherStaffId.present) {
      map['teacher_staff_id'] = Variable<String>(teacherStaffId.value);
    }
    if (room.present) {
      map['room'] = Variable<String>(room.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<String>(updatedAt.value);
    }
    if (syncEpoch.present) {
      map['sync_epoch'] = Variable<int>(syncEpoch.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('TimetableEntriesCompanion(')
          ..write('id: $id, ')
          ..write('branchId: $branchId, ')
          ..write('sectionId: $sectionId, ')
          ..write('periodId: $periodId, ')
          ..write('dayOfWeek: $dayOfWeek, ')
          ..write('subjectId: $subjectId, ')
          ..write('teacherStaffId: $teacherStaffId, ')
          ..write('room: $room, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $ExamResultsTable extends ExamResults
    with TableInfo<$ExamResultsTable, LocalExamResult> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $ExamResultsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _studentIdMeta = const VerificationMeta(
    'studentId',
  );
  @override
  late final GeneratedColumn<String> studentId = GeneratedColumn<String>(
    'student_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _examIdMeta = const VerificationMeta('examId');
  @override
  late final GeneratedColumn<String> examId = GeneratedColumn<String>(
    'exam_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _examNameMeta = const VerificationMeta(
    'examName',
  );
  @override
  late final GeneratedColumn<String> examName = GeneratedColumn<String>(
    'exam_name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _academicYearMeta = const VerificationMeta(
    'academicYear',
  );
  @override
  late final GeneratedColumn<String> academicYear = GeneratedColumn<String>(
    'academic_year',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _subjectIdMeta = const VerificationMeta(
    'subjectId',
  );
  @override
  late final GeneratedColumn<String> subjectId = GeneratedColumn<String>(
    'subject_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _subjectNameMeta = const VerificationMeta(
    'subjectName',
  );
  @override
  late final GeneratedColumn<String> subjectName = GeneratedColumn<String>(
    'subject_name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _marksMeta = const VerificationMeta('marks');
  @override
  late final GeneratedColumn<double> marks = GeneratedColumn<double>(
    'marks',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _absentMeta = const VerificationMeta('absent');
  @override
  late final GeneratedColumn<bool> absent = GeneratedColumn<bool>(
    'absent',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("absent" IN (0, 1))',
    ),
  );
  static const VerificationMeta _totalMarksMeta = const VerificationMeta(
    'totalMarks',
  );
  @override
  late final GeneratedColumn<double> totalMarks = GeneratedColumn<double>(
    'total_marks',
    aliasedName,
    false,
    type: DriftSqlType.double,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _percentageMeta = const VerificationMeta(
    'percentage',
  );
  @override
  late final GeneratedColumn<double> percentage = GeneratedColumn<double>(
    'percentage',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _gradeMeta = const VerificationMeta('grade');
  @override
  late final GeneratedColumn<String> grade = GeneratedColumn<String>(
    'grade',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _gradePointMeta = const VerificationMeta(
    'gradePoint',
  );
  @override
  late final GeneratedColumn<double> gradePoint = GeneratedColumn<double>(
    'grade_point',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _passedMeta = const VerificationMeta('passed');
  @override
  late final GeneratedColumn<bool> passed = GeneratedColumn<bool>(
    'passed',
    aliasedName,
    true,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("passed" IN (0, 1))',
    ),
  );
  static const VerificationMeta _remarkMeta = const VerificationMeta('remark');
  @override
  late final GeneratedColumn<String> remark = GeneratedColumn<String>(
    'remark',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _signedOffByMeta = const VerificationMeta(
    'signedOffBy',
  );
  @override
  late final GeneratedColumn<String> signedOffBy = GeneratedColumn<String>(
    'signed_off_by',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _publishedAtMeta = const VerificationMeta(
    'publishedAt',
  );
  @override
  late final GeneratedColumn<String> publishedAt = GeneratedColumn<String>(
    'published_at',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _syncEpochMeta = const VerificationMeta(
    'syncEpoch',
  );
  @override
  late final GeneratedColumn<int> syncEpoch = GeneratedColumn<int>(
    'sync_epoch',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    studentId,
    examId,
    examName,
    academicYear,
    subjectId,
    subjectName,
    marks,
    absent,
    totalMarks,
    percentage,
    grade,
    gradePoint,
    passed,
    remark,
    signedOffBy,
    publishedAt,
    syncEpoch,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'exam_results';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalExamResult> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('student_id')) {
      context.handle(
        _studentIdMeta,
        studentId.isAcceptableOrUnknown(data['student_id']!, _studentIdMeta),
      );
    } else if (isInserting) {
      context.missing(_studentIdMeta);
    }
    if (data.containsKey('exam_id')) {
      context.handle(
        _examIdMeta,
        examId.isAcceptableOrUnknown(data['exam_id']!, _examIdMeta),
      );
    } else if (isInserting) {
      context.missing(_examIdMeta);
    }
    if (data.containsKey('exam_name')) {
      context.handle(
        _examNameMeta,
        examName.isAcceptableOrUnknown(data['exam_name']!, _examNameMeta),
      );
    } else if (isInserting) {
      context.missing(_examNameMeta);
    }
    if (data.containsKey('academic_year')) {
      context.handle(
        _academicYearMeta,
        academicYear.isAcceptableOrUnknown(
          data['academic_year']!,
          _academicYearMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_academicYearMeta);
    }
    if (data.containsKey('subject_id')) {
      context.handle(
        _subjectIdMeta,
        subjectId.isAcceptableOrUnknown(data['subject_id']!, _subjectIdMeta),
      );
    } else if (isInserting) {
      context.missing(_subjectIdMeta);
    }
    if (data.containsKey('subject_name')) {
      context.handle(
        _subjectNameMeta,
        subjectName.isAcceptableOrUnknown(
          data['subject_name']!,
          _subjectNameMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_subjectNameMeta);
    }
    if (data.containsKey('marks')) {
      context.handle(
        _marksMeta,
        marks.isAcceptableOrUnknown(data['marks']!, _marksMeta),
      );
    }
    if (data.containsKey('absent')) {
      context.handle(
        _absentMeta,
        absent.isAcceptableOrUnknown(data['absent']!, _absentMeta),
      );
    } else if (isInserting) {
      context.missing(_absentMeta);
    }
    if (data.containsKey('total_marks')) {
      context.handle(
        _totalMarksMeta,
        totalMarks.isAcceptableOrUnknown(data['total_marks']!, _totalMarksMeta),
      );
    } else if (isInserting) {
      context.missing(_totalMarksMeta);
    }
    if (data.containsKey('percentage')) {
      context.handle(
        _percentageMeta,
        percentage.isAcceptableOrUnknown(data['percentage']!, _percentageMeta),
      );
    }
    if (data.containsKey('grade')) {
      context.handle(
        _gradeMeta,
        grade.isAcceptableOrUnknown(data['grade']!, _gradeMeta),
      );
    }
    if (data.containsKey('grade_point')) {
      context.handle(
        _gradePointMeta,
        gradePoint.isAcceptableOrUnknown(data['grade_point']!, _gradePointMeta),
      );
    }
    if (data.containsKey('passed')) {
      context.handle(
        _passedMeta,
        passed.isAcceptableOrUnknown(data['passed']!, _passedMeta),
      );
    }
    if (data.containsKey('remark')) {
      context.handle(
        _remarkMeta,
        remark.isAcceptableOrUnknown(data['remark']!, _remarkMeta),
      );
    }
    if (data.containsKey('signed_off_by')) {
      context.handle(
        _signedOffByMeta,
        signedOffBy.isAcceptableOrUnknown(
          data['signed_off_by']!,
          _signedOffByMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_signedOffByMeta);
    }
    if (data.containsKey('published_at')) {
      context.handle(
        _publishedAtMeta,
        publishedAt.isAcceptableOrUnknown(
          data['published_at']!,
          _publishedAtMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_publishedAtMeta);
    }
    if (data.containsKey('sync_epoch')) {
      context.handle(
        _syncEpochMeta,
        syncEpoch.isAcceptableOrUnknown(data['sync_epoch']!, _syncEpochMeta),
      );
    } else if (isInserting) {
      context.missing(_syncEpochMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalExamResult map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalExamResult(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      studentId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}student_id'],
      )!,
      examId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}exam_id'],
      )!,
      examName: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}exam_name'],
      )!,
      academicYear: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}academic_year'],
      )!,
      subjectId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}subject_id'],
      )!,
      subjectName: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}subject_name'],
      )!,
      marks: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}marks'],
      ),
      absent: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}absent'],
      )!,
      totalMarks: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}total_marks'],
      )!,
      percentage: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}percentage'],
      ),
      grade: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}grade'],
      ),
      gradePoint: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}grade_point'],
      ),
      passed: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}passed'],
      ),
      remark: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}remark'],
      ),
      signedOffBy: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}signed_off_by'],
      )!,
      publishedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}published_at'],
      )!,
      syncEpoch: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sync_epoch'],
      )!,
    );
  }

  @override
  $ExamResultsTable createAlias(String alias) {
    return $ExamResultsTable(attachedDatabase, alias);
  }
}

class LocalExamResult extends DataClass implements Insertable<LocalExamResult> {
  final String id;
  final String studentId;
  final String examId;
  final String examName;
  final String academicYear;
  final String subjectId;
  final String subjectName;
  final double? marks;
  final bool absent;
  final double totalMarks;
  final double? percentage;
  final String? grade;
  final double? gradePoint;
  final bool? passed;
  final String? remark;
  final String signedOffBy;
  final String publishedAt;
  final int syncEpoch;
  const LocalExamResult({
    required this.id,
    required this.studentId,
    required this.examId,
    required this.examName,
    required this.academicYear,
    required this.subjectId,
    required this.subjectName,
    this.marks,
    required this.absent,
    required this.totalMarks,
    this.percentage,
    this.grade,
    this.gradePoint,
    this.passed,
    this.remark,
    required this.signedOffBy,
    required this.publishedAt,
    required this.syncEpoch,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['student_id'] = Variable<String>(studentId);
    map['exam_id'] = Variable<String>(examId);
    map['exam_name'] = Variable<String>(examName);
    map['academic_year'] = Variable<String>(academicYear);
    map['subject_id'] = Variable<String>(subjectId);
    map['subject_name'] = Variable<String>(subjectName);
    if (!nullToAbsent || marks != null) {
      map['marks'] = Variable<double>(marks);
    }
    map['absent'] = Variable<bool>(absent);
    map['total_marks'] = Variable<double>(totalMarks);
    if (!nullToAbsent || percentage != null) {
      map['percentage'] = Variable<double>(percentage);
    }
    if (!nullToAbsent || grade != null) {
      map['grade'] = Variable<String>(grade);
    }
    if (!nullToAbsent || gradePoint != null) {
      map['grade_point'] = Variable<double>(gradePoint);
    }
    if (!nullToAbsent || passed != null) {
      map['passed'] = Variable<bool>(passed);
    }
    if (!nullToAbsent || remark != null) {
      map['remark'] = Variable<String>(remark);
    }
    map['signed_off_by'] = Variable<String>(signedOffBy);
    map['published_at'] = Variable<String>(publishedAt);
    map['sync_epoch'] = Variable<int>(syncEpoch);
    return map;
  }

  ExamResultsCompanion toCompanion(bool nullToAbsent) {
    return ExamResultsCompanion(
      id: Value(id),
      studentId: Value(studentId),
      examId: Value(examId),
      examName: Value(examName),
      academicYear: Value(academicYear),
      subjectId: Value(subjectId),
      subjectName: Value(subjectName),
      marks: marks == null && nullToAbsent
          ? const Value.absent()
          : Value(marks),
      absent: Value(absent),
      totalMarks: Value(totalMarks),
      percentage: percentage == null && nullToAbsent
          ? const Value.absent()
          : Value(percentage),
      grade: grade == null && nullToAbsent
          ? const Value.absent()
          : Value(grade),
      gradePoint: gradePoint == null && nullToAbsent
          ? const Value.absent()
          : Value(gradePoint),
      passed: passed == null && nullToAbsent
          ? const Value.absent()
          : Value(passed),
      remark: remark == null && nullToAbsent
          ? const Value.absent()
          : Value(remark),
      signedOffBy: Value(signedOffBy),
      publishedAt: Value(publishedAt),
      syncEpoch: Value(syncEpoch),
    );
  }

  factory LocalExamResult.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalExamResult(
      id: serializer.fromJson<String>(json['id']),
      studentId: serializer.fromJson<String>(json['studentId']),
      examId: serializer.fromJson<String>(json['examId']),
      examName: serializer.fromJson<String>(json['examName']),
      academicYear: serializer.fromJson<String>(json['academicYear']),
      subjectId: serializer.fromJson<String>(json['subjectId']),
      subjectName: serializer.fromJson<String>(json['subjectName']),
      marks: serializer.fromJson<double?>(json['marks']),
      absent: serializer.fromJson<bool>(json['absent']),
      totalMarks: serializer.fromJson<double>(json['totalMarks']),
      percentage: serializer.fromJson<double?>(json['percentage']),
      grade: serializer.fromJson<String?>(json['grade']),
      gradePoint: serializer.fromJson<double?>(json['gradePoint']),
      passed: serializer.fromJson<bool?>(json['passed']),
      remark: serializer.fromJson<String?>(json['remark']),
      signedOffBy: serializer.fromJson<String>(json['signedOffBy']),
      publishedAt: serializer.fromJson<String>(json['publishedAt']),
      syncEpoch: serializer.fromJson<int>(json['syncEpoch']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'studentId': serializer.toJson<String>(studentId),
      'examId': serializer.toJson<String>(examId),
      'examName': serializer.toJson<String>(examName),
      'academicYear': serializer.toJson<String>(academicYear),
      'subjectId': serializer.toJson<String>(subjectId),
      'subjectName': serializer.toJson<String>(subjectName),
      'marks': serializer.toJson<double?>(marks),
      'absent': serializer.toJson<bool>(absent),
      'totalMarks': serializer.toJson<double>(totalMarks),
      'percentage': serializer.toJson<double?>(percentage),
      'grade': serializer.toJson<String?>(grade),
      'gradePoint': serializer.toJson<double?>(gradePoint),
      'passed': serializer.toJson<bool?>(passed),
      'remark': serializer.toJson<String?>(remark),
      'signedOffBy': serializer.toJson<String>(signedOffBy),
      'publishedAt': serializer.toJson<String>(publishedAt),
      'syncEpoch': serializer.toJson<int>(syncEpoch),
    };
  }

  LocalExamResult copyWith({
    String? id,
    String? studentId,
    String? examId,
    String? examName,
    String? academicYear,
    String? subjectId,
    String? subjectName,
    Value<double?> marks = const Value.absent(),
    bool? absent,
    double? totalMarks,
    Value<double?> percentage = const Value.absent(),
    Value<String?> grade = const Value.absent(),
    Value<double?> gradePoint = const Value.absent(),
    Value<bool?> passed = const Value.absent(),
    Value<String?> remark = const Value.absent(),
    String? signedOffBy,
    String? publishedAt,
    int? syncEpoch,
  }) => LocalExamResult(
    id: id ?? this.id,
    studentId: studentId ?? this.studentId,
    examId: examId ?? this.examId,
    examName: examName ?? this.examName,
    academicYear: academicYear ?? this.academicYear,
    subjectId: subjectId ?? this.subjectId,
    subjectName: subjectName ?? this.subjectName,
    marks: marks.present ? marks.value : this.marks,
    absent: absent ?? this.absent,
    totalMarks: totalMarks ?? this.totalMarks,
    percentage: percentage.present ? percentage.value : this.percentage,
    grade: grade.present ? grade.value : this.grade,
    gradePoint: gradePoint.present ? gradePoint.value : this.gradePoint,
    passed: passed.present ? passed.value : this.passed,
    remark: remark.present ? remark.value : this.remark,
    signedOffBy: signedOffBy ?? this.signedOffBy,
    publishedAt: publishedAt ?? this.publishedAt,
    syncEpoch: syncEpoch ?? this.syncEpoch,
  );
  LocalExamResult copyWithCompanion(ExamResultsCompanion data) {
    return LocalExamResult(
      id: data.id.present ? data.id.value : this.id,
      studentId: data.studentId.present ? data.studentId.value : this.studentId,
      examId: data.examId.present ? data.examId.value : this.examId,
      examName: data.examName.present ? data.examName.value : this.examName,
      academicYear: data.academicYear.present
          ? data.academicYear.value
          : this.academicYear,
      subjectId: data.subjectId.present ? data.subjectId.value : this.subjectId,
      subjectName: data.subjectName.present
          ? data.subjectName.value
          : this.subjectName,
      marks: data.marks.present ? data.marks.value : this.marks,
      absent: data.absent.present ? data.absent.value : this.absent,
      totalMarks: data.totalMarks.present
          ? data.totalMarks.value
          : this.totalMarks,
      percentage: data.percentage.present
          ? data.percentage.value
          : this.percentage,
      grade: data.grade.present ? data.grade.value : this.grade,
      gradePoint: data.gradePoint.present
          ? data.gradePoint.value
          : this.gradePoint,
      passed: data.passed.present ? data.passed.value : this.passed,
      remark: data.remark.present ? data.remark.value : this.remark,
      signedOffBy: data.signedOffBy.present
          ? data.signedOffBy.value
          : this.signedOffBy,
      publishedAt: data.publishedAt.present
          ? data.publishedAt.value
          : this.publishedAt,
      syncEpoch: data.syncEpoch.present ? data.syncEpoch.value : this.syncEpoch,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalExamResult(')
          ..write('id: $id, ')
          ..write('studentId: $studentId, ')
          ..write('examId: $examId, ')
          ..write('examName: $examName, ')
          ..write('academicYear: $academicYear, ')
          ..write('subjectId: $subjectId, ')
          ..write('subjectName: $subjectName, ')
          ..write('marks: $marks, ')
          ..write('absent: $absent, ')
          ..write('totalMarks: $totalMarks, ')
          ..write('percentage: $percentage, ')
          ..write('grade: $grade, ')
          ..write('gradePoint: $gradePoint, ')
          ..write('passed: $passed, ')
          ..write('remark: $remark, ')
          ..write('signedOffBy: $signedOffBy, ')
          ..write('publishedAt: $publishedAt, ')
          ..write('syncEpoch: $syncEpoch')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    studentId,
    examId,
    examName,
    academicYear,
    subjectId,
    subjectName,
    marks,
    absent,
    totalMarks,
    percentage,
    grade,
    gradePoint,
    passed,
    remark,
    signedOffBy,
    publishedAt,
    syncEpoch,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalExamResult &&
          other.id == this.id &&
          other.studentId == this.studentId &&
          other.examId == this.examId &&
          other.examName == this.examName &&
          other.academicYear == this.academicYear &&
          other.subjectId == this.subjectId &&
          other.subjectName == this.subjectName &&
          other.marks == this.marks &&
          other.absent == this.absent &&
          other.totalMarks == this.totalMarks &&
          other.percentage == this.percentage &&
          other.grade == this.grade &&
          other.gradePoint == this.gradePoint &&
          other.passed == this.passed &&
          other.remark == this.remark &&
          other.signedOffBy == this.signedOffBy &&
          other.publishedAt == this.publishedAt &&
          other.syncEpoch == this.syncEpoch);
}

class ExamResultsCompanion extends UpdateCompanion<LocalExamResult> {
  final Value<String> id;
  final Value<String> studentId;
  final Value<String> examId;
  final Value<String> examName;
  final Value<String> academicYear;
  final Value<String> subjectId;
  final Value<String> subjectName;
  final Value<double?> marks;
  final Value<bool> absent;
  final Value<double> totalMarks;
  final Value<double?> percentage;
  final Value<String?> grade;
  final Value<double?> gradePoint;
  final Value<bool?> passed;
  final Value<String?> remark;
  final Value<String> signedOffBy;
  final Value<String> publishedAt;
  final Value<int> syncEpoch;
  final Value<int> rowid;
  const ExamResultsCompanion({
    this.id = const Value.absent(),
    this.studentId = const Value.absent(),
    this.examId = const Value.absent(),
    this.examName = const Value.absent(),
    this.academicYear = const Value.absent(),
    this.subjectId = const Value.absent(),
    this.subjectName = const Value.absent(),
    this.marks = const Value.absent(),
    this.absent = const Value.absent(),
    this.totalMarks = const Value.absent(),
    this.percentage = const Value.absent(),
    this.grade = const Value.absent(),
    this.gradePoint = const Value.absent(),
    this.passed = const Value.absent(),
    this.remark = const Value.absent(),
    this.signedOffBy = const Value.absent(),
    this.publishedAt = const Value.absent(),
    this.syncEpoch = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  ExamResultsCompanion.insert({
    required String id,
    required String studentId,
    required String examId,
    required String examName,
    required String academicYear,
    required String subjectId,
    required String subjectName,
    this.marks = const Value.absent(),
    required bool absent,
    required double totalMarks,
    this.percentage = const Value.absent(),
    this.grade = const Value.absent(),
    this.gradePoint = const Value.absent(),
    this.passed = const Value.absent(),
    this.remark = const Value.absent(),
    required String signedOffBy,
    required String publishedAt,
    required int syncEpoch,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       studentId = Value(studentId),
       examId = Value(examId),
       examName = Value(examName),
       academicYear = Value(academicYear),
       subjectId = Value(subjectId),
       subjectName = Value(subjectName),
       absent = Value(absent),
       totalMarks = Value(totalMarks),
       signedOffBy = Value(signedOffBy),
       publishedAt = Value(publishedAt),
       syncEpoch = Value(syncEpoch);
  static Insertable<LocalExamResult> custom({
    Expression<String>? id,
    Expression<String>? studentId,
    Expression<String>? examId,
    Expression<String>? examName,
    Expression<String>? academicYear,
    Expression<String>? subjectId,
    Expression<String>? subjectName,
    Expression<double>? marks,
    Expression<bool>? absent,
    Expression<double>? totalMarks,
    Expression<double>? percentage,
    Expression<String>? grade,
    Expression<double>? gradePoint,
    Expression<bool>? passed,
    Expression<String>? remark,
    Expression<String>? signedOffBy,
    Expression<String>? publishedAt,
    Expression<int>? syncEpoch,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (studentId != null) 'student_id': studentId,
      if (examId != null) 'exam_id': examId,
      if (examName != null) 'exam_name': examName,
      if (academicYear != null) 'academic_year': academicYear,
      if (subjectId != null) 'subject_id': subjectId,
      if (subjectName != null) 'subject_name': subjectName,
      if (marks != null) 'marks': marks,
      if (absent != null) 'absent': absent,
      if (totalMarks != null) 'total_marks': totalMarks,
      if (percentage != null) 'percentage': percentage,
      if (grade != null) 'grade': grade,
      if (gradePoint != null) 'grade_point': gradePoint,
      if (passed != null) 'passed': passed,
      if (remark != null) 'remark': remark,
      if (signedOffBy != null) 'signed_off_by': signedOffBy,
      if (publishedAt != null) 'published_at': publishedAt,
      if (syncEpoch != null) 'sync_epoch': syncEpoch,
      if (rowid != null) 'rowid': rowid,
    });
  }

  ExamResultsCompanion copyWith({
    Value<String>? id,
    Value<String>? studentId,
    Value<String>? examId,
    Value<String>? examName,
    Value<String>? academicYear,
    Value<String>? subjectId,
    Value<String>? subjectName,
    Value<double?>? marks,
    Value<bool>? absent,
    Value<double>? totalMarks,
    Value<double?>? percentage,
    Value<String?>? grade,
    Value<double?>? gradePoint,
    Value<bool?>? passed,
    Value<String?>? remark,
    Value<String>? signedOffBy,
    Value<String>? publishedAt,
    Value<int>? syncEpoch,
    Value<int>? rowid,
  }) {
    return ExamResultsCompanion(
      id: id ?? this.id,
      studentId: studentId ?? this.studentId,
      examId: examId ?? this.examId,
      examName: examName ?? this.examName,
      academicYear: academicYear ?? this.academicYear,
      subjectId: subjectId ?? this.subjectId,
      subjectName: subjectName ?? this.subjectName,
      marks: marks ?? this.marks,
      absent: absent ?? this.absent,
      totalMarks: totalMarks ?? this.totalMarks,
      percentage: percentage ?? this.percentage,
      grade: grade ?? this.grade,
      gradePoint: gradePoint ?? this.gradePoint,
      passed: passed ?? this.passed,
      remark: remark ?? this.remark,
      signedOffBy: signedOffBy ?? this.signedOffBy,
      publishedAt: publishedAt ?? this.publishedAt,
      syncEpoch: syncEpoch ?? this.syncEpoch,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (studentId.present) {
      map['student_id'] = Variable<String>(studentId.value);
    }
    if (examId.present) {
      map['exam_id'] = Variable<String>(examId.value);
    }
    if (examName.present) {
      map['exam_name'] = Variable<String>(examName.value);
    }
    if (academicYear.present) {
      map['academic_year'] = Variable<String>(academicYear.value);
    }
    if (subjectId.present) {
      map['subject_id'] = Variable<String>(subjectId.value);
    }
    if (subjectName.present) {
      map['subject_name'] = Variable<String>(subjectName.value);
    }
    if (marks.present) {
      map['marks'] = Variable<double>(marks.value);
    }
    if (absent.present) {
      map['absent'] = Variable<bool>(absent.value);
    }
    if (totalMarks.present) {
      map['total_marks'] = Variable<double>(totalMarks.value);
    }
    if (percentage.present) {
      map['percentage'] = Variable<double>(percentage.value);
    }
    if (grade.present) {
      map['grade'] = Variable<String>(grade.value);
    }
    if (gradePoint.present) {
      map['grade_point'] = Variable<double>(gradePoint.value);
    }
    if (passed.present) {
      map['passed'] = Variable<bool>(passed.value);
    }
    if (remark.present) {
      map['remark'] = Variable<String>(remark.value);
    }
    if (signedOffBy.present) {
      map['signed_off_by'] = Variable<String>(signedOffBy.value);
    }
    if (publishedAt.present) {
      map['published_at'] = Variable<String>(publishedAt.value);
    }
    if (syncEpoch.present) {
      map['sync_epoch'] = Variable<int>(syncEpoch.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('ExamResultsCompanion(')
          ..write('id: $id, ')
          ..write('studentId: $studentId, ')
          ..write('examId: $examId, ')
          ..write('examName: $examName, ')
          ..write('academicYear: $academicYear, ')
          ..write('subjectId: $subjectId, ')
          ..write('subjectName: $subjectName, ')
          ..write('marks: $marks, ')
          ..write('absent: $absent, ')
          ..write('totalMarks: $totalMarks, ')
          ..write('percentage: $percentage, ')
          ..write('grade: $grade, ')
          ..write('gradePoint: $gradePoint, ')
          ..write('passed: $passed, ')
          ..write('remark: $remark, ')
          ..write('signedOffBy: $signedOffBy, ')
          ..write('publishedAt: $publishedAt, ')
          ..write('syncEpoch: $syncEpoch, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $ChatChannelsTable extends ChatChannels
    with TableInfo<$ChatChannelsTable, LocalChatChannel> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $ChatChannelsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _branchIdMeta = const VerificationMeta(
    'branchId',
  );
  @override
  late final GeneratedColumn<String> branchId = GeneratedColumn<String>(
    'branch_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _kindMeta = const VerificationMeta('kind');
  @override
  late final GeneratedColumn<String> kind = GeneratedColumn<String>(
    'kind',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sectionIdMeta = const VerificationMeta(
    'sectionId',
  );
  @override
  late final GeneratedColumn<String> sectionId = GeneratedColumn<String>(
    'section_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _nameMeta = const VerificationMeta('name');
  @override
  late final GeneratedColumn<String> name = GeneratedColumn<String>(
    'name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _topicMeta = const VerificationMeta('topic');
  @override
  late final GeneratedColumn<String> topic = GeneratedColumn<String>(
    'topic',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _statusMeta = const VerificationMeta('status');
  @override
  late final GeneratedColumn<String> status = GeneratedColumn<String>(
    'status',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _moderatorUserIdMeta = const VerificationMeta(
    'moderatorUserId',
  );
  @override
  late final GeneratedColumn<String> moderatorUserId = GeneratedColumn<String>(
    'moderator_user_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _memberRoleMeta = const VerificationMeta(
    'memberRole',
  );
  @override
  late final GeneratedColumn<String> memberRole = GeneratedColumn<String>(
    'member_role',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _leftMeta = const VerificationMeta('left');
  @override
  late final GeneratedColumn<bool> left = GeneratedColumn<bool>(
    'left',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("left" IN (0, 1))',
    ),
  );
  static const VerificationMeta _archivedAtMeta = const VerificationMeta(
    'archivedAt',
  );
  @override
  late final GeneratedColumn<String> archivedAt = GeneratedColumn<String>(
    'archived_at',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<String> updatedAt = GeneratedColumn<String>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _syncEpochMeta = const VerificationMeta(
    'syncEpoch',
  );
  @override
  late final GeneratedColumn<int> syncEpoch = GeneratedColumn<int>(
    'sync_epoch',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    branchId,
    kind,
    sectionId,
    name,
    topic,
    status,
    moderatorUserId,
    memberRole,
    left,
    archivedAt,
    updatedAt,
    syncEpoch,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'chat_channels';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalChatChannel> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('branch_id')) {
      context.handle(
        _branchIdMeta,
        branchId.isAcceptableOrUnknown(data['branch_id']!, _branchIdMeta),
      );
    } else if (isInserting) {
      context.missing(_branchIdMeta);
    }
    if (data.containsKey('kind')) {
      context.handle(
        _kindMeta,
        kind.isAcceptableOrUnknown(data['kind']!, _kindMeta),
      );
    } else if (isInserting) {
      context.missing(_kindMeta);
    }
    if (data.containsKey('section_id')) {
      context.handle(
        _sectionIdMeta,
        sectionId.isAcceptableOrUnknown(data['section_id']!, _sectionIdMeta),
      );
    }
    if (data.containsKey('name')) {
      context.handle(
        _nameMeta,
        name.isAcceptableOrUnknown(data['name']!, _nameMeta),
      );
    } else if (isInserting) {
      context.missing(_nameMeta);
    }
    if (data.containsKey('topic')) {
      context.handle(
        _topicMeta,
        topic.isAcceptableOrUnknown(data['topic']!, _topicMeta),
      );
    }
    if (data.containsKey('status')) {
      context.handle(
        _statusMeta,
        status.isAcceptableOrUnknown(data['status']!, _statusMeta),
      );
    } else if (isInserting) {
      context.missing(_statusMeta);
    }
    if (data.containsKey('moderator_user_id')) {
      context.handle(
        _moderatorUserIdMeta,
        moderatorUserId.isAcceptableOrUnknown(
          data['moderator_user_id']!,
          _moderatorUserIdMeta,
        ),
      );
    }
    if (data.containsKey('member_role')) {
      context.handle(
        _memberRoleMeta,
        memberRole.isAcceptableOrUnknown(data['member_role']!, _memberRoleMeta),
      );
    }
    if (data.containsKey('left')) {
      context.handle(
        _leftMeta,
        left.isAcceptableOrUnknown(data['left']!, _leftMeta),
      );
    } else if (isInserting) {
      context.missing(_leftMeta);
    }
    if (data.containsKey('archived_at')) {
      context.handle(
        _archivedAtMeta,
        archivedAt.isAcceptableOrUnknown(data['archived_at']!, _archivedAtMeta),
      );
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('sync_epoch')) {
      context.handle(
        _syncEpochMeta,
        syncEpoch.isAcceptableOrUnknown(data['sync_epoch']!, _syncEpochMeta),
      );
    } else if (isInserting) {
      context.missing(_syncEpochMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalChatChannel map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalChatChannel(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      branchId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}branch_id'],
      )!,
      kind: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}kind'],
      )!,
      sectionId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}section_id'],
      ),
      name: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}name'],
      )!,
      topic: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}topic'],
      ),
      status: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}status'],
      )!,
      moderatorUserId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}moderator_user_id'],
      ),
      memberRole: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}member_role'],
      ),
      left: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}left'],
      )!,
      archivedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}archived_at'],
      ),
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}updated_at'],
      )!,
      syncEpoch: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sync_epoch'],
      )!,
    );
  }

  @override
  $ChatChannelsTable createAlias(String alias) {
    return $ChatChannelsTable(attachedDatabase, alias);
  }
}

class LocalChatChannel extends DataClass
    implements Insertable<LocalChatChannel> {
  final String id;
  final String branchId;
  final String kind;
  final String? sectionId;
  final String name;
  final String? topic;
  final String status;
  final String? moderatorUserId;
  final String? memberRole;

  /// This person's seat has ended: readable, closed.
  final bool left;
  final String? archivedAt;
  final String updatedAt;
  final int syncEpoch;
  const LocalChatChannel({
    required this.id,
    required this.branchId,
    required this.kind,
    this.sectionId,
    required this.name,
    this.topic,
    required this.status,
    this.moderatorUserId,
    this.memberRole,
    required this.left,
    this.archivedAt,
    required this.updatedAt,
    required this.syncEpoch,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['branch_id'] = Variable<String>(branchId);
    map['kind'] = Variable<String>(kind);
    if (!nullToAbsent || sectionId != null) {
      map['section_id'] = Variable<String>(sectionId);
    }
    map['name'] = Variable<String>(name);
    if (!nullToAbsent || topic != null) {
      map['topic'] = Variable<String>(topic);
    }
    map['status'] = Variable<String>(status);
    if (!nullToAbsent || moderatorUserId != null) {
      map['moderator_user_id'] = Variable<String>(moderatorUserId);
    }
    if (!nullToAbsent || memberRole != null) {
      map['member_role'] = Variable<String>(memberRole);
    }
    map['left'] = Variable<bool>(left);
    if (!nullToAbsent || archivedAt != null) {
      map['archived_at'] = Variable<String>(archivedAt);
    }
    map['updated_at'] = Variable<String>(updatedAt);
    map['sync_epoch'] = Variable<int>(syncEpoch);
    return map;
  }

  ChatChannelsCompanion toCompanion(bool nullToAbsent) {
    return ChatChannelsCompanion(
      id: Value(id),
      branchId: Value(branchId),
      kind: Value(kind),
      sectionId: sectionId == null && nullToAbsent
          ? const Value.absent()
          : Value(sectionId),
      name: Value(name),
      topic: topic == null && nullToAbsent
          ? const Value.absent()
          : Value(topic),
      status: Value(status),
      moderatorUserId: moderatorUserId == null && nullToAbsent
          ? const Value.absent()
          : Value(moderatorUserId),
      memberRole: memberRole == null && nullToAbsent
          ? const Value.absent()
          : Value(memberRole),
      left: Value(left),
      archivedAt: archivedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(archivedAt),
      updatedAt: Value(updatedAt),
      syncEpoch: Value(syncEpoch),
    );
  }

  factory LocalChatChannel.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalChatChannel(
      id: serializer.fromJson<String>(json['id']),
      branchId: serializer.fromJson<String>(json['branchId']),
      kind: serializer.fromJson<String>(json['kind']),
      sectionId: serializer.fromJson<String?>(json['sectionId']),
      name: serializer.fromJson<String>(json['name']),
      topic: serializer.fromJson<String?>(json['topic']),
      status: serializer.fromJson<String>(json['status']),
      moderatorUserId: serializer.fromJson<String?>(json['moderatorUserId']),
      memberRole: serializer.fromJson<String?>(json['memberRole']),
      left: serializer.fromJson<bool>(json['left']),
      archivedAt: serializer.fromJson<String?>(json['archivedAt']),
      updatedAt: serializer.fromJson<String>(json['updatedAt']),
      syncEpoch: serializer.fromJson<int>(json['syncEpoch']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'branchId': serializer.toJson<String>(branchId),
      'kind': serializer.toJson<String>(kind),
      'sectionId': serializer.toJson<String?>(sectionId),
      'name': serializer.toJson<String>(name),
      'topic': serializer.toJson<String?>(topic),
      'status': serializer.toJson<String>(status),
      'moderatorUserId': serializer.toJson<String?>(moderatorUserId),
      'memberRole': serializer.toJson<String?>(memberRole),
      'left': serializer.toJson<bool>(left),
      'archivedAt': serializer.toJson<String?>(archivedAt),
      'updatedAt': serializer.toJson<String>(updatedAt),
      'syncEpoch': serializer.toJson<int>(syncEpoch),
    };
  }

  LocalChatChannel copyWith({
    String? id,
    String? branchId,
    String? kind,
    Value<String?> sectionId = const Value.absent(),
    String? name,
    Value<String?> topic = const Value.absent(),
    String? status,
    Value<String?> moderatorUserId = const Value.absent(),
    Value<String?> memberRole = const Value.absent(),
    bool? left,
    Value<String?> archivedAt = const Value.absent(),
    String? updatedAt,
    int? syncEpoch,
  }) => LocalChatChannel(
    id: id ?? this.id,
    branchId: branchId ?? this.branchId,
    kind: kind ?? this.kind,
    sectionId: sectionId.present ? sectionId.value : this.sectionId,
    name: name ?? this.name,
    topic: topic.present ? topic.value : this.topic,
    status: status ?? this.status,
    moderatorUserId: moderatorUserId.present
        ? moderatorUserId.value
        : this.moderatorUserId,
    memberRole: memberRole.present ? memberRole.value : this.memberRole,
    left: left ?? this.left,
    archivedAt: archivedAt.present ? archivedAt.value : this.archivedAt,
    updatedAt: updatedAt ?? this.updatedAt,
    syncEpoch: syncEpoch ?? this.syncEpoch,
  );
  LocalChatChannel copyWithCompanion(ChatChannelsCompanion data) {
    return LocalChatChannel(
      id: data.id.present ? data.id.value : this.id,
      branchId: data.branchId.present ? data.branchId.value : this.branchId,
      kind: data.kind.present ? data.kind.value : this.kind,
      sectionId: data.sectionId.present ? data.sectionId.value : this.sectionId,
      name: data.name.present ? data.name.value : this.name,
      topic: data.topic.present ? data.topic.value : this.topic,
      status: data.status.present ? data.status.value : this.status,
      moderatorUserId: data.moderatorUserId.present
          ? data.moderatorUserId.value
          : this.moderatorUserId,
      memberRole: data.memberRole.present
          ? data.memberRole.value
          : this.memberRole,
      left: data.left.present ? data.left.value : this.left,
      archivedAt: data.archivedAt.present
          ? data.archivedAt.value
          : this.archivedAt,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      syncEpoch: data.syncEpoch.present ? data.syncEpoch.value : this.syncEpoch,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalChatChannel(')
          ..write('id: $id, ')
          ..write('branchId: $branchId, ')
          ..write('kind: $kind, ')
          ..write('sectionId: $sectionId, ')
          ..write('name: $name, ')
          ..write('topic: $topic, ')
          ..write('status: $status, ')
          ..write('moderatorUserId: $moderatorUserId, ')
          ..write('memberRole: $memberRole, ')
          ..write('left: $left, ')
          ..write('archivedAt: $archivedAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    branchId,
    kind,
    sectionId,
    name,
    topic,
    status,
    moderatorUserId,
    memberRole,
    left,
    archivedAt,
    updatedAt,
    syncEpoch,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalChatChannel &&
          other.id == this.id &&
          other.branchId == this.branchId &&
          other.kind == this.kind &&
          other.sectionId == this.sectionId &&
          other.name == this.name &&
          other.topic == this.topic &&
          other.status == this.status &&
          other.moderatorUserId == this.moderatorUserId &&
          other.memberRole == this.memberRole &&
          other.left == this.left &&
          other.archivedAt == this.archivedAt &&
          other.updatedAt == this.updatedAt &&
          other.syncEpoch == this.syncEpoch);
}

class ChatChannelsCompanion extends UpdateCompanion<LocalChatChannel> {
  final Value<String> id;
  final Value<String> branchId;
  final Value<String> kind;
  final Value<String?> sectionId;
  final Value<String> name;
  final Value<String?> topic;
  final Value<String> status;
  final Value<String?> moderatorUserId;
  final Value<String?> memberRole;
  final Value<bool> left;
  final Value<String?> archivedAt;
  final Value<String> updatedAt;
  final Value<int> syncEpoch;
  final Value<int> rowid;
  const ChatChannelsCompanion({
    this.id = const Value.absent(),
    this.branchId = const Value.absent(),
    this.kind = const Value.absent(),
    this.sectionId = const Value.absent(),
    this.name = const Value.absent(),
    this.topic = const Value.absent(),
    this.status = const Value.absent(),
    this.moderatorUserId = const Value.absent(),
    this.memberRole = const Value.absent(),
    this.left = const Value.absent(),
    this.archivedAt = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.syncEpoch = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  ChatChannelsCompanion.insert({
    required String id,
    required String branchId,
    required String kind,
    this.sectionId = const Value.absent(),
    required String name,
    this.topic = const Value.absent(),
    required String status,
    this.moderatorUserId = const Value.absent(),
    this.memberRole = const Value.absent(),
    required bool left,
    this.archivedAt = const Value.absent(),
    required String updatedAt,
    required int syncEpoch,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       branchId = Value(branchId),
       kind = Value(kind),
       name = Value(name),
       status = Value(status),
       left = Value(left),
       updatedAt = Value(updatedAt),
       syncEpoch = Value(syncEpoch);
  static Insertable<LocalChatChannel> custom({
    Expression<String>? id,
    Expression<String>? branchId,
    Expression<String>? kind,
    Expression<String>? sectionId,
    Expression<String>? name,
    Expression<String>? topic,
    Expression<String>? status,
    Expression<String>? moderatorUserId,
    Expression<String>? memberRole,
    Expression<bool>? left,
    Expression<String>? archivedAt,
    Expression<String>? updatedAt,
    Expression<int>? syncEpoch,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (branchId != null) 'branch_id': branchId,
      if (kind != null) 'kind': kind,
      if (sectionId != null) 'section_id': sectionId,
      if (name != null) 'name': name,
      if (topic != null) 'topic': topic,
      if (status != null) 'status': status,
      if (moderatorUserId != null) 'moderator_user_id': moderatorUserId,
      if (memberRole != null) 'member_role': memberRole,
      if (left != null) 'left': left,
      if (archivedAt != null) 'archived_at': archivedAt,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (syncEpoch != null) 'sync_epoch': syncEpoch,
      if (rowid != null) 'rowid': rowid,
    });
  }

  ChatChannelsCompanion copyWith({
    Value<String>? id,
    Value<String>? branchId,
    Value<String>? kind,
    Value<String?>? sectionId,
    Value<String>? name,
    Value<String?>? topic,
    Value<String>? status,
    Value<String?>? moderatorUserId,
    Value<String?>? memberRole,
    Value<bool>? left,
    Value<String?>? archivedAt,
    Value<String>? updatedAt,
    Value<int>? syncEpoch,
    Value<int>? rowid,
  }) {
    return ChatChannelsCompanion(
      id: id ?? this.id,
      branchId: branchId ?? this.branchId,
      kind: kind ?? this.kind,
      sectionId: sectionId ?? this.sectionId,
      name: name ?? this.name,
      topic: topic ?? this.topic,
      status: status ?? this.status,
      moderatorUserId: moderatorUserId ?? this.moderatorUserId,
      memberRole: memberRole ?? this.memberRole,
      left: left ?? this.left,
      archivedAt: archivedAt ?? this.archivedAt,
      updatedAt: updatedAt ?? this.updatedAt,
      syncEpoch: syncEpoch ?? this.syncEpoch,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (branchId.present) {
      map['branch_id'] = Variable<String>(branchId.value);
    }
    if (kind.present) {
      map['kind'] = Variable<String>(kind.value);
    }
    if (sectionId.present) {
      map['section_id'] = Variable<String>(sectionId.value);
    }
    if (name.present) {
      map['name'] = Variable<String>(name.value);
    }
    if (topic.present) {
      map['topic'] = Variable<String>(topic.value);
    }
    if (status.present) {
      map['status'] = Variable<String>(status.value);
    }
    if (moderatorUserId.present) {
      map['moderator_user_id'] = Variable<String>(moderatorUserId.value);
    }
    if (memberRole.present) {
      map['member_role'] = Variable<String>(memberRole.value);
    }
    if (left.present) {
      map['left'] = Variable<bool>(left.value);
    }
    if (archivedAt.present) {
      map['archived_at'] = Variable<String>(archivedAt.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<String>(updatedAt.value);
    }
    if (syncEpoch.present) {
      map['sync_epoch'] = Variable<int>(syncEpoch.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('ChatChannelsCompanion(')
          ..write('id: $id, ')
          ..write('branchId: $branchId, ')
          ..write('kind: $kind, ')
          ..write('sectionId: $sectionId, ')
          ..write('name: $name, ')
          ..write('topic: $topic, ')
          ..write('status: $status, ')
          ..write('moderatorUserId: $moderatorUserId, ')
          ..write('memberRole: $memberRole, ')
          ..write('left: $left, ')
          ..write('archivedAt: $archivedAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $ChatMessagesTable extends ChatMessages
    with TableInfo<$ChatMessagesTable, LocalChatMessage> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $ChatMessagesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _channelIdMeta = const VerificationMeta(
    'channelId',
  );
  @override
  late final GeneratedColumn<String> channelId = GeneratedColumn<String>(
    'channel_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _authorUserIdMeta = const VerificationMeta(
    'authorUserId',
  );
  @override
  late final GeneratedColumn<String> authorUserId = GeneratedColumn<String>(
    'author_user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _authorLabelMeta = const VerificationMeta(
    'authorLabel',
  );
  @override
  late final GeneratedColumn<String> authorLabel = GeneratedColumn<String>(
    'author_label',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _bodyMeta = const VerificationMeta('body');
  @override
  late final GeneratedColumn<String> body = GeneratedColumn<String>(
    'body',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _receivedAtMeta = const VerificationMeta(
    'receivedAt',
  );
  @override
  late final GeneratedColumn<String> receivedAt = GeneratedColumn<String>(
    'received_at',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _withdrawnMeta = const VerificationMeta(
    'withdrawn',
  );
  @override
  late final GeneratedColumn<bool> withdrawn = GeneratedColumn<bool>(
    'withdrawn',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("withdrawn" IN (0, 1))',
    ),
  );
  static const VerificationMeta _recordMeta = const VerificationMeta('record');
  @override
  late final GeneratedColumn<String> record = GeneratedColumn<String>(
    'record',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _syncEpochMeta = const VerificationMeta(
    'syncEpoch',
  );
  @override
  late final GeneratedColumn<int> syncEpoch = GeneratedColumn<int>(
    'sync_epoch',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    channelId,
    authorUserId,
    authorLabel,
    body,
    receivedAt,
    withdrawn,
    record,
    syncEpoch,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'chat_messages';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalChatMessage> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('channel_id')) {
      context.handle(
        _channelIdMeta,
        channelId.isAcceptableOrUnknown(data['channel_id']!, _channelIdMeta),
      );
    } else if (isInserting) {
      context.missing(_channelIdMeta);
    }
    if (data.containsKey('author_user_id')) {
      context.handle(
        _authorUserIdMeta,
        authorUserId.isAcceptableOrUnknown(
          data['author_user_id']!,
          _authorUserIdMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_authorUserIdMeta);
    }
    if (data.containsKey('author_label')) {
      context.handle(
        _authorLabelMeta,
        authorLabel.isAcceptableOrUnknown(
          data['author_label']!,
          _authorLabelMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_authorLabelMeta);
    }
    if (data.containsKey('body')) {
      context.handle(
        _bodyMeta,
        body.isAcceptableOrUnknown(data['body']!, _bodyMeta),
      );
    }
    if (data.containsKey('received_at')) {
      context.handle(
        _receivedAtMeta,
        receivedAt.isAcceptableOrUnknown(data['received_at']!, _receivedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_receivedAtMeta);
    }
    if (data.containsKey('withdrawn')) {
      context.handle(
        _withdrawnMeta,
        withdrawn.isAcceptableOrUnknown(data['withdrawn']!, _withdrawnMeta),
      );
    } else if (isInserting) {
      context.missing(_withdrawnMeta);
    }
    if (data.containsKey('record')) {
      context.handle(
        _recordMeta,
        record.isAcceptableOrUnknown(data['record']!, _recordMeta),
      );
    } else if (isInserting) {
      context.missing(_recordMeta);
    }
    if (data.containsKey('sync_epoch')) {
      context.handle(
        _syncEpochMeta,
        syncEpoch.isAcceptableOrUnknown(data['sync_epoch']!, _syncEpochMeta),
      );
    } else if (isInserting) {
      context.missing(_syncEpochMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalChatMessage map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalChatMessage(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      channelId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}channel_id'],
      )!,
      authorUserId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}author_user_id'],
      )!,
      authorLabel: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}author_label'],
      )!,
      body: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}body'],
      ),
      receivedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}received_at'],
      )!,
      withdrawn: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}withdrawn'],
      )!,
      record: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}record'],
      )!,
      syncEpoch: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sync_epoch'],
      )!,
    );
  }

  @override
  $ChatMessagesTable createAlias(String alias) {
    return $ChatMessagesTable(attachedDatabase, alias);
  }
}

class LocalChatMessage extends DataClass
    implements Insertable<LocalChatMessage> {
  final String id;
  final String channelId;
  final String authorUserId;
  final String authorLabel;

  /// Null when withdrawn, and when this person may not read it.
  final String? body;
  final String receivedAt;
  final bool withdrawn;

  /// The whole record as served (JSON): reactions, files, receipts, edits.
  /// A screen reads what it needs from it; nothing is kept beyond what was sent.
  final String record;
  final int syncEpoch;
  const LocalChatMessage({
    required this.id,
    required this.channelId,
    required this.authorUserId,
    required this.authorLabel,
    this.body,
    required this.receivedAt,
    required this.withdrawn,
    required this.record,
    required this.syncEpoch,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['channel_id'] = Variable<String>(channelId);
    map['author_user_id'] = Variable<String>(authorUserId);
    map['author_label'] = Variable<String>(authorLabel);
    if (!nullToAbsent || body != null) {
      map['body'] = Variable<String>(body);
    }
    map['received_at'] = Variable<String>(receivedAt);
    map['withdrawn'] = Variable<bool>(withdrawn);
    map['record'] = Variable<String>(record);
    map['sync_epoch'] = Variable<int>(syncEpoch);
    return map;
  }

  ChatMessagesCompanion toCompanion(bool nullToAbsent) {
    return ChatMessagesCompanion(
      id: Value(id),
      channelId: Value(channelId),
      authorUserId: Value(authorUserId),
      authorLabel: Value(authorLabel),
      body: body == null && nullToAbsent ? const Value.absent() : Value(body),
      receivedAt: Value(receivedAt),
      withdrawn: Value(withdrawn),
      record: Value(record),
      syncEpoch: Value(syncEpoch),
    );
  }

  factory LocalChatMessage.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalChatMessage(
      id: serializer.fromJson<String>(json['id']),
      channelId: serializer.fromJson<String>(json['channelId']),
      authorUserId: serializer.fromJson<String>(json['authorUserId']),
      authorLabel: serializer.fromJson<String>(json['authorLabel']),
      body: serializer.fromJson<String?>(json['body']),
      receivedAt: serializer.fromJson<String>(json['receivedAt']),
      withdrawn: serializer.fromJson<bool>(json['withdrawn']),
      record: serializer.fromJson<String>(json['record']),
      syncEpoch: serializer.fromJson<int>(json['syncEpoch']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'channelId': serializer.toJson<String>(channelId),
      'authorUserId': serializer.toJson<String>(authorUserId),
      'authorLabel': serializer.toJson<String>(authorLabel),
      'body': serializer.toJson<String?>(body),
      'receivedAt': serializer.toJson<String>(receivedAt),
      'withdrawn': serializer.toJson<bool>(withdrawn),
      'record': serializer.toJson<String>(record),
      'syncEpoch': serializer.toJson<int>(syncEpoch),
    };
  }

  LocalChatMessage copyWith({
    String? id,
    String? channelId,
    String? authorUserId,
    String? authorLabel,
    Value<String?> body = const Value.absent(),
    String? receivedAt,
    bool? withdrawn,
    String? record,
    int? syncEpoch,
  }) => LocalChatMessage(
    id: id ?? this.id,
    channelId: channelId ?? this.channelId,
    authorUserId: authorUserId ?? this.authorUserId,
    authorLabel: authorLabel ?? this.authorLabel,
    body: body.present ? body.value : this.body,
    receivedAt: receivedAt ?? this.receivedAt,
    withdrawn: withdrawn ?? this.withdrawn,
    record: record ?? this.record,
    syncEpoch: syncEpoch ?? this.syncEpoch,
  );
  LocalChatMessage copyWithCompanion(ChatMessagesCompanion data) {
    return LocalChatMessage(
      id: data.id.present ? data.id.value : this.id,
      channelId: data.channelId.present ? data.channelId.value : this.channelId,
      authorUserId: data.authorUserId.present
          ? data.authorUserId.value
          : this.authorUserId,
      authorLabel: data.authorLabel.present
          ? data.authorLabel.value
          : this.authorLabel,
      body: data.body.present ? data.body.value : this.body,
      receivedAt: data.receivedAt.present
          ? data.receivedAt.value
          : this.receivedAt,
      withdrawn: data.withdrawn.present ? data.withdrawn.value : this.withdrawn,
      record: data.record.present ? data.record.value : this.record,
      syncEpoch: data.syncEpoch.present ? data.syncEpoch.value : this.syncEpoch,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalChatMessage(')
          ..write('id: $id, ')
          ..write('channelId: $channelId, ')
          ..write('authorUserId: $authorUserId, ')
          ..write('authorLabel: $authorLabel, ')
          ..write('body: $body, ')
          ..write('receivedAt: $receivedAt, ')
          ..write('withdrawn: $withdrawn, ')
          ..write('record: $record, ')
          ..write('syncEpoch: $syncEpoch')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    channelId,
    authorUserId,
    authorLabel,
    body,
    receivedAt,
    withdrawn,
    record,
    syncEpoch,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalChatMessage &&
          other.id == this.id &&
          other.channelId == this.channelId &&
          other.authorUserId == this.authorUserId &&
          other.authorLabel == this.authorLabel &&
          other.body == this.body &&
          other.receivedAt == this.receivedAt &&
          other.withdrawn == this.withdrawn &&
          other.record == this.record &&
          other.syncEpoch == this.syncEpoch);
}

class ChatMessagesCompanion extends UpdateCompanion<LocalChatMessage> {
  final Value<String> id;
  final Value<String> channelId;
  final Value<String> authorUserId;
  final Value<String> authorLabel;
  final Value<String?> body;
  final Value<String> receivedAt;
  final Value<bool> withdrawn;
  final Value<String> record;
  final Value<int> syncEpoch;
  final Value<int> rowid;
  const ChatMessagesCompanion({
    this.id = const Value.absent(),
    this.channelId = const Value.absent(),
    this.authorUserId = const Value.absent(),
    this.authorLabel = const Value.absent(),
    this.body = const Value.absent(),
    this.receivedAt = const Value.absent(),
    this.withdrawn = const Value.absent(),
    this.record = const Value.absent(),
    this.syncEpoch = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  ChatMessagesCompanion.insert({
    required String id,
    required String channelId,
    required String authorUserId,
    required String authorLabel,
    this.body = const Value.absent(),
    required String receivedAt,
    required bool withdrawn,
    required String record,
    required int syncEpoch,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       channelId = Value(channelId),
       authorUserId = Value(authorUserId),
       authorLabel = Value(authorLabel),
       receivedAt = Value(receivedAt),
       withdrawn = Value(withdrawn),
       record = Value(record),
       syncEpoch = Value(syncEpoch);
  static Insertable<LocalChatMessage> custom({
    Expression<String>? id,
    Expression<String>? channelId,
    Expression<String>? authorUserId,
    Expression<String>? authorLabel,
    Expression<String>? body,
    Expression<String>? receivedAt,
    Expression<bool>? withdrawn,
    Expression<String>? record,
    Expression<int>? syncEpoch,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (channelId != null) 'channel_id': channelId,
      if (authorUserId != null) 'author_user_id': authorUserId,
      if (authorLabel != null) 'author_label': authorLabel,
      if (body != null) 'body': body,
      if (receivedAt != null) 'received_at': receivedAt,
      if (withdrawn != null) 'withdrawn': withdrawn,
      if (record != null) 'record': record,
      if (syncEpoch != null) 'sync_epoch': syncEpoch,
      if (rowid != null) 'rowid': rowid,
    });
  }

  ChatMessagesCompanion copyWith({
    Value<String>? id,
    Value<String>? channelId,
    Value<String>? authorUserId,
    Value<String>? authorLabel,
    Value<String?>? body,
    Value<String>? receivedAt,
    Value<bool>? withdrawn,
    Value<String>? record,
    Value<int>? syncEpoch,
    Value<int>? rowid,
  }) {
    return ChatMessagesCompanion(
      id: id ?? this.id,
      channelId: channelId ?? this.channelId,
      authorUserId: authorUserId ?? this.authorUserId,
      authorLabel: authorLabel ?? this.authorLabel,
      body: body ?? this.body,
      receivedAt: receivedAt ?? this.receivedAt,
      withdrawn: withdrawn ?? this.withdrawn,
      record: record ?? this.record,
      syncEpoch: syncEpoch ?? this.syncEpoch,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (channelId.present) {
      map['channel_id'] = Variable<String>(channelId.value);
    }
    if (authorUserId.present) {
      map['author_user_id'] = Variable<String>(authorUserId.value);
    }
    if (authorLabel.present) {
      map['author_label'] = Variable<String>(authorLabel.value);
    }
    if (body.present) {
      map['body'] = Variable<String>(body.value);
    }
    if (receivedAt.present) {
      map['received_at'] = Variable<String>(receivedAt.value);
    }
    if (withdrawn.present) {
      map['withdrawn'] = Variable<bool>(withdrawn.value);
    }
    if (record.present) {
      map['record'] = Variable<String>(record.value);
    }
    if (syncEpoch.present) {
      map['sync_epoch'] = Variable<int>(syncEpoch.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('ChatMessagesCompanion(')
          ..write('id: $id, ')
          ..write('channelId: $channelId, ')
          ..write('authorUserId: $authorUserId, ')
          ..write('authorLabel: $authorLabel, ')
          ..write('body: $body, ')
          ..write('receivedAt: $receivedAt, ')
          ..write('withdrawn: $withdrawn, ')
          ..write('record: $record, ')
          ..write('syncEpoch: $syncEpoch, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $ContentItemsTable extends ContentItems
    with TableInfo<$ContentItemsTable, LocalContentItem> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $ContentItemsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _branchIdMeta = const VerificationMeta(
    'branchId',
  );
  @override
  late final GeneratedColumn<String> branchId = GeneratedColumn<String>(
    'branch_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _kindMeta = const VerificationMeta('kind');
  @override
  late final GeneratedColumn<String> kind = GeneratedColumn<String>(
    'kind',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _titleMeta = const VerificationMeta('title');
  @override
  late final GeneratedColumn<String> title = GeneratedColumn<String>(
    'title',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _descriptionMeta = const VerificationMeta(
    'description',
  );
  @override
  late final GeneratedColumn<String> description = GeneratedColumn<String>(
    'description',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _classIdMeta = const VerificationMeta(
    'classId',
  );
  @override
  late final GeneratedColumn<String> classId = GeneratedColumn<String>(
    'class_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _subjectIdMeta = const VerificationMeta(
    'subjectId',
  );
  @override
  late final GeneratedColumn<String> subjectId = GeneratedColumn<String>(
    'subject_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _originMeta = const VerificationMeta('origin');
  @override
  late final GeneratedColumn<String> origin = GeneratedColumn<String>(
    'origin',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _languageMeta = const VerificationMeta(
    'language',
  );
  @override
  late final GeneratedColumn<String> language = GeneratedColumn<String>(
    'language',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _visibilityMeta = const VerificationMeta(
    'visibility',
  );
  @override
  late final GeneratedColumn<String> visibility = GeneratedColumn<String>(
    'visibility',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _durationSecondsMeta = const VerificationMeta(
    'durationSeconds',
  );
  @override
  late final GeneratedColumn<int> durationSeconds = GeneratedColumn<int>(
    'duration_seconds',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _reviewStateMeta = const VerificationMeta(
    'reviewState',
  );
  @override
  late final GeneratedColumn<String> reviewState = GeneratedColumn<String>(
    'review_state',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<String> updatedAt = GeneratedColumn<String>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _syncEpochMeta = const VerificationMeta(
    'syncEpoch',
  );
  @override
  late final GeneratedColumn<int> syncEpoch = GeneratedColumn<int>(
    'sync_epoch',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    branchId,
    kind,
    title,
    description,
    classId,
    subjectId,
    origin,
    language,
    visibility,
    durationSeconds,
    reviewState,
    updatedAt,
    syncEpoch,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'content_items';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalContentItem> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('branch_id')) {
      context.handle(
        _branchIdMeta,
        branchId.isAcceptableOrUnknown(data['branch_id']!, _branchIdMeta),
      );
    }
    if (data.containsKey('kind')) {
      context.handle(
        _kindMeta,
        kind.isAcceptableOrUnknown(data['kind']!, _kindMeta),
      );
    } else if (isInserting) {
      context.missing(_kindMeta);
    }
    if (data.containsKey('title')) {
      context.handle(
        _titleMeta,
        title.isAcceptableOrUnknown(data['title']!, _titleMeta),
      );
    } else if (isInserting) {
      context.missing(_titleMeta);
    }
    if (data.containsKey('description')) {
      context.handle(
        _descriptionMeta,
        description.isAcceptableOrUnknown(
          data['description']!,
          _descriptionMeta,
        ),
      );
    }
    if (data.containsKey('class_id')) {
      context.handle(
        _classIdMeta,
        classId.isAcceptableOrUnknown(data['class_id']!, _classIdMeta),
      );
    }
    if (data.containsKey('subject_id')) {
      context.handle(
        _subjectIdMeta,
        subjectId.isAcceptableOrUnknown(data['subject_id']!, _subjectIdMeta),
      );
    }
    if (data.containsKey('origin')) {
      context.handle(
        _originMeta,
        origin.isAcceptableOrUnknown(data['origin']!, _originMeta),
      );
    } else if (isInserting) {
      context.missing(_originMeta);
    }
    if (data.containsKey('language')) {
      context.handle(
        _languageMeta,
        language.isAcceptableOrUnknown(data['language']!, _languageMeta),
      );
    } else if (isInserting) {
      context.missing(_languageMeta);
    }
    if (data.containsKey('visibility')) {
      context.handle(
        _visibilityMeta,
        visibility.isAcceptableOrUnknown(data['visibility']!, _visibilityMeta),
      );
    } else if (isInserting) {
      context.missing(_visibilityMeta);
    }
    if (data.containsKey('duration_seconds')) {
      context.handle(
        _durationSecondsMeta,
        durationSeconds.isAcceptableOrUnknown(
          data['duration_seconds']!,
          _durationSecondsMeta,
        ),
      );
    }
    if (data.containsKey('review_state')) {
      context.handle(
        _reviewStateMeta,
        reviewState.isAcceptableOrUnknown(
          data['review_state']!,
          _reviewStateMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_reviewStateMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('sync_epoch')) {
      context.handle(
        _syncEpochMeta,
        syncEpoch.isAcceptableOrUnknown(data['sync_epoch']!, _syncEpochMeta),
      );
    } else if (isInserting) {
      context.missing(_syncEpochMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalContentItem map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalContentItem(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      branchId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}branch_id'],
      ),
      kind: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}kind'],
      )!,
      title: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}title'],
      )!,
      description: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}description'],
      ),
      classId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}class_id'],
      ),
      subjectId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}subject_id'],
      ),
      origin: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}origin'],
      )!,
      language: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}language'],
      )!,
      visibility: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}visibility'],
      )!,
      durationSeconds: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}duration_seconds'],
      ),
      reviewState: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}review_state'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}updated_at'],
      )!,
      syncEpoch: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sync_epoch'],
      )!,
    );
  }

  @override
  $ContentItemsTable createAlias(String alias) {
    return $ContentItemsTable(attachedDatabase, alias);
  }
}

class LocalContentItem extends DataClass
    implements Insertable<LocalContentItem> {
  final String id;

  /// Null: every campus.
  final String? branchId;
  final String kind;
  final String title;
  final String? description;
  final String? classId;
  final String? subjectId;
  final String origin;
  final String language;
  final String visibility;
  final int? durationSeconds;
  final String reviewState;
  final String updatedAt;
  final int syncEpoch;
  const LocalContentItem({
    required this.id,
    this.branchId,
    required this.kind,
    required this.title,
    this.description,
    this.classId,
    this.subjectId,
    required this.origin,
    required this.language,
    required this.visibility,
    this.durationSeconds,
    required this.reviewState,
    required this.updatedAt,
    required this.syncEpoch,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    if (!nullToAbsent || branchId != null) {
      map['branch_id'] = Variable<String>(branchId);
    }
    map['kind'] = Variable<String>(kind);
    map['title'] = Variable<String>(title);
    if (!nullToAbsent || description != null) {
      map['description'] = Variable<String>(description);
    }
    if (!nullToAbsent || classId != null) {
      map['class_id'] = Variable<String>(classId);
    }
    if (!nullToAbsent || subjectId != null) {
      map['subject_id'] = Variable<String>(subjectId);
    }
    map['origin'] = Variable<String>(origin);
    map['language'] = Variable<String>(language);
    map['visibility'] = Variable<String>(visibility);
    if (!nullToAbsent || durationSeconds != null) {
      map['duration_seconds'] = Variable<int>(durationSeconds);
    }
    map['review_state'] = Variable<String>(reviewState);
    map['updated_at'] = Variable<String>(updatedAt);
    map['sync_epoch'] = Variable<int>(syncEpoch);
    return map;
  }

  ContentItemsCompanion toCompanion(bool nullToAbsent) {
    return ContentItemsCompanion(
      id: Value(id),
      branchId: branchId == null && nullToAbsent
          ? const Value.absent()
          : Value(branchId),
      kind: Value(kind),
      title: Value(title),
      description: description == null && nullToAbsent
          ? const Value.absent()
          : Value(description),
      classId: classId == null && nullToAbsent
          ? const Value.absent()
          : Value(classId),
      subjectId: subjectId == null && nullToAbsent
          ? const Value.absent()
          : Value(subjectId),
      origin: Value(origin),
      language: Value(language),
      visibility: Value(visibility),
      durationSeconds: durationSeconds == null && nullToAbsent
          ? const Value.absent()
          : Value(durationSeconds),
      reviewState: Value(reviewState),
      updatedAt: Value(updatedAt),
      syncEpoch: Value(syncEpoch),
    );
  }

  factory LocalContentItem.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalContentItem(
      id: serializer.fromJson<String>(json['id']),
      branchId: serializer.fromJson<String?>(json['branchId']),
      kind: serializer.fromJson<String>(json['kind']),
      title: serializer.fromJson<String>(json['title']),
      description: serializer.fromJson<String?>(json['description']),
      classId: serializer.fromJson<String?>(json['classId']),
      subjectId: serializer.fromJson<String?>(json['subjectId']),
      origin: serializer.fromJson<String>(json['origin']),
      language: serializer.fromJson<String>(json['language']),
      visibility: serializer.fromJson<String>(json['visibility']),
      durationSeconds: serializer.fromJson<int?>(json['durationSeconds']),
      reviewState: serializer.fromJson<String>(json['reviewState']),
      updatedAt: serializer.fromJson<String>(json['updatedAt']),
      syncEpoch: serializer.fromJson<int>(json['syncEpoch']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'branchId': serializer.toJson<String?>(branchId),
      'kind': serializer.toJson<String>(kind),
      'title': serializer.toJson<String>(title),
      'description': serializer.toJson<String?>(description),
      'classId': serializer.toJson<String?>(classId),
      'subjectId': serializer.toJson<String?>(subjectId),
      'origin': serializer.toJson<String>(origin),
      'language': serializer.toJson<String>(language),
      'visibility': serializer.toJson<String>(visibility),
      'durationSeconds': serializer.toJson<int?>(durationSeconds),
      'reviewState': serializer.toJson<String>(reviewState),
      'updatedAt': serializer.toJson<String>(updatedAt),
      'syncEpoch': serializer.toJson<int>(syncEpoch),
    };
  }

  LocalContentItem copyWith({
    String? id,
    Value<String?> branchId = const Value.absent(),
    String? kind,
    String? title,
    Value<String?> description = const Value.absent(),
    Value<String?> classId = const Value.absent(),
    Value<String?> subjectId = const Value.absent(),
    String? origin,
    String? language,
    String? visibility,
    Value<int?> durationSeconds = const Value.absent(),
    String? reviewState,
    String? updatedAt,
    int? syncEpoch,
  }) => LocalContentItem(
    id: id ?? this.id,
    branchId: branchId.present ? branchId.value : this.branchId,
    kind: kind ?? this.kind,
    title: title ?? this.title,
    description: description.present ? description.value : this.description,
    classId: classId.present ? classId.value : this.classId,
    subjectId: subjectId.present ? subjectId.value : this.subjectId,
    origin: origin ?? this.origin,
    language: language ?? this.language,
    visibility: visibility ?? this.visibility,
    durationSeconds: durationSeconds.present
        ? durationSeconds.value
        : this.durationSeconds,
    reviewState: reviewState ?? this.reviewState,
    updatedAt: updatedAt ?? this.updatedAt,
    syncEpoch: syncEpoch ?? this.syncEpoch,
  );
  LocalContentItem copyWithCompanion(ContentItemsCompanion data) {
    return LocalContentItem(
      id: data.id.present ? data.id.value : this.id,
      branchId: data.branchId.present ? data.branchId.value : this.branchId,
      kind: data.kind.present ? data.kind.value : this.kind,
      title: data.title.present ? data.title.value : this.title,
      description: data.description.present
          ? data.description.value
          : this.description,
      classId: data.classId.present ? data.classId.value : this.classId,
      subjectId: data.subjectId.present ? data.subjectId.value : this.subjectId,
      origin: data.origin.present ? data.origin.value : this.origin,
      language: data.language.present ? data.language.value : this.language,
      visibility: data.visibility.present
          ? data.visibility.value
          : this.visibility,
      durationSeconds: data.durationSeconds.present
          ? data.durationSeconds.value
          : this.durationSeconds,
      reviewState: data.reviewState.present
          ? data.reviewState.value
          : this.reviewState,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      syncEpoch: data.syncEpoch.present ? data.syncEpoch.value : this.syncEpoch,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalContentItem(')
          ..write('id: $id, ')
          ..write('branchId: $branchId, ')
          ..write('kind: $kind, ')
          ..write('title: $title, ')
          ..write('description: $description, ')
          ..write('classId: $classId, ')
          ..write('subjectId: $subjectId, ')
          ..write('origin: $origin, ')
          ..write('language: $language, ')
          ..write('visibility: $visibility, ')
          ..write('durationSeconds: $durationSeconds, ')
          ..write('reviewState: $reviewState, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    branchId,
    kind,
    title,
    description,
    classId,
    subjectId,
    origin,
    language,
    visibility,
    durationSeconds,
    reviewState,
    updatedAt,
    syncEpoch,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalContentItem &&
          other.id == this.id &&
          other.branchId == this.branchId &&
          other.kind == this.kind &&
          other.title == this.title &&
          other.description == this.description &&
          other.classId == this.classId &&
          other.subjectId == this.subjectId &&
          other.origin == this.origin &&
          other.language == this.language &&
          other.visibility == this.visibility &&
          other.durationSeconds == this.durationSeconds &&
          other.reviewState == this.reviewState &&
          other.updatedAt == this.updatedAt &&
          other.syncEpoch == this.syncEpoch);
}

class ContentItemsCompanion extends UpdateCompanion<LocalContentItem> {
  final Value<String> id;
  final Value<String?> branchId;
  final Value<String> kind;
  final Value<String> title;
  final Value<String?> description;
  final Value<String?> classId;
  final Value<String?> subjectId;
  final Value<String> origin;
  final Value<String> language;
  final Value<String> visibility;
  final Value<int?> durationSeconds;
  final Value<String> reviewState;
  final Value<String> updatedAt;
  final Value<int> syncEpoch;
  final Value<int> rowid;
  const ContentItemsCompanion({
    this.id = const Value.absent(),
    this.branchId = const Value.absent(),
    this.kind = const Value.absent(),
    this.title = const Value.absent(),
    this.description = const Value.absent(),
    this.classId = const Value.absent(),
    this.subjectId = const Value.absent(),
    this.origin = const Value.absent(),
    this.language = const Value.absent(),
    this.visibility = const Value.absent(),
    this.durationSeconds = const Value.absent(),
    this.reviewState = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.syncEpoch = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  ContentItemsCompanion.insert({
    required String id,
    this.branchId = const Value.absent(),
    required String kind,
    required String title,
    this.description = const Value.absent(),
    this.classId = const Value.absent(),
    this.subjectId = const Value.absent(),
    required String origin,
    required String language,
    required String visibility,
    this.durationSeconds = const Value.absent(),
    required String reviewState,
    required String updatedAt,
    required int syncEpoch,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       kind = Value(kind),
       title = Value(title),
       origin = Value(origin),
       language = Value(language),
       visibility = Value(visibility),
       reviewState = Value(reviewState),
       updatedAt = Value(updatedAt),
       syncEpoch = Value(syncEpoch);
  static Insertable<LocalContentItem> custom({
    Expression<String>? id,
    Expression<String>? branchId,
    Expression<String>? kind,
    Expression<String>? title,
    Expression<String>? description,
    Expression<String>? classId,
    Expression<String>? subjectId,
    Expression<String>? origin,
    Expression<String>? language,
    Expression<String>? visibility,
    Expression<int>? durationSeconds,
    Expression<String>? reviewState,
    Expression<String>? updatedAt,
    Expression<int>? syncEpoch,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (branchId != null) 'branch_id': branchId,
      if (kind != null) 'kind': kind,
      if (title != null) 'title': title,
      if (description != null) 'description': description,
      if (classId != null) 'class_id': classId,
      if (subjectId != null) 'subject_id': subjectId,
      if (origin != null) 'origin': origin,
      if (language != null) 'language': language,
      if (visibility != null) 'visibility': visibility,
      if (durationSeconds != null) 'duration_seconds': durationSeconds,
      if (reviewState != null) 'review_state': reviewState,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (syncEpoch != null) 'sync_epoch': syncEpoch,
      if (rowid != null) 'rowid': rowid,
    });
  }

  ContentItemsCompanion copyWith({
    Value<String>? id,
    Value<String?>? branchId,
    Value<String>? kind,
    Value<String>? title,
    Value<String?>? description,
    Value<String?>? classId,
    Value<String?>? subjectId,
    Value<String>? origin,
    Value<String>? language,
    Value<String>? visibility,
    Value<int?>? durationSeconds,
    Value<String>? reviewState,
    Value<String>? updatedAt,
    Value<int>? syncEpoch,
    Value<int>? rowid,
  }) {
    return ContentItemsCompanion(
      id: id ?? this.id,
      branchId: branchId ?? this.branchId,
      kind: kind ?? this.kind,
      title: title ?? this.title,
      description: description ?? this.description,
      classId: classId ?? this.classId,
      subjectId: subjectId ?? this.subjectId,
      origin: origin ?? this.origin,
      language: language ?? this.language,
      visibility: visibility ?? this.visibility,
      durationSeconds: durationSeconds ?? this.durationSeconds,
      reviewState: reviewState ?? this.reviewState,
      updatedAt: updatedAt ?? this.updatedAt,
      syncEpoch: syncEpoch ?? this.syncEpoch,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (branchId.present) {
      map['branch_id'] = Variable<String>(branchId.value);
    }
    if (kind.present) {
      map['kind'] = Variable<String>(kind.value);
    }
    if (title.present) {
      map['title'] = Variable<String>(title.value);
    }
    if (description.present) {
      map['description'] = Variable<String>(description.value);
    }
    if (classId.present) {
      map['class_id'] = Variable<String>(classId.value);
    }
    if (subjectId.present) {
      map['subject_id'] = Variable<String>(subjectId.value);
    }
    if (origin.present) {
      map['origin'] = Variable<String>(origin.value);
    }
    if (language.present) {
      map['language'] = Variable<String>(language.value);
    }
    if (visibility.present) {
      map['visibility'] = Variable<String>(visibility.value);
    }
    if (durationSeconds.present) {
      map['duration_seconds'] = Variable<int>(durationSeconds.value);
    }
    if (reviewState.present) {
      map['review_state'] = Variable<String>(reviewState.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<String>(updatedAt.value);
    }
    if (syncEpoch.present) {
      map['sync_epoch'] = Variable<int>(syncEpoch.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('ContentItemsCompanion(')
          ..write('id: $id, ')
          ..write('branchId: $branchId, ')
          ..write('kind: $kind, ')
          ..write('title: $title, ')
          ..write('description: $description, ')
          ..write('classId: $classId, ')
          ..write('subjectId: $subjectId, ')
          ..write('origin: $origin, ')
          ..write('language: $language, ')
          ..write('visibility: $visibility, ')
          ..write('durationSeconds: $durationSeconds, ')
          ..write('reviewState: $reviewState, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $ContentProgressRowsTable extends ContentProgressRows
    with TableInfo<$ContentProgressRowsTable, LocalContentProgress> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $ContentProgressRowsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _studentIdMeta = const VerificationMeta(
    'studentId',
  );
  @override
  late final GeneratedColumn<String> studentId = GeneratedColumn<String>(
    'student_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _contentItemIdMeta = const VerificationMeta(
    'contentItemId',
  );
  @override
  late final GeneratedColumn<String> contentItemId = GeneratedColumn<String>(
    'content_item_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _furthestPositionMsMeta =
      const VerificationMeta('furthestPositionMs');
  @override
  late final GeneratedColumn<int> furthestPositionMs = GeneratedColumn<int>(
    'furthest_position_ms',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _watchedMsMeta = const VerificationMeta(
    'watchedMs',
  );
  @override
  late final GeneratedColumn<int> watchedMs = GeneratedColumn<int>(
    'watched_ms',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _completedAtMeta = const VerificationMeta(
    'completedAt',
  );
  @override
  late final GeneratedColumn<String> completedAt = GeneratedColumn<String>(
    'completed_at',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _scorePercentMeta = const VerificationMeta(
    'scorePercent',
  );
  @override
  late final GeneratedColumn<int> scorePercent = GeneratedColumn<int>(
    'score_percent',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _attemptsMeta = const VerificationMeta(
    'attempts',
  );
  @override
  late final GeneratedColumn<int> attempts = GeneratedColumn<int>(
    'attempts',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<String> updatedAt = GeneratedColumn<String>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _syncEpochMeta = const VerificationMeta(
    'syncEpoch',
  );
  @override
  late final GeneratedColumn<int> syncEpoch = GeneratedColumn<int>(
    'sync_epoch',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    studentId,
    contentItemId,
    furthestPositionMs,
    watchedMs,
    completedAt,
    scorePercent,
    attempts,
    updatedAt,
    syncEpoch,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'content_progress';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalContentProgress> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('student_id')) {
      context.handle(
        _studentIdMeta,
        studentId.isAcceptableOrUnknown(data['student_id']!, _studentIdMeta),
      );
    } else if (isInserting) {
      context.missing(_studentIdMeta);
    }
    if (data.containsKey('content_item_id')) {
      context.handle(
        _contentItemIdMeta,
        contentItemId.isAcceptableOrUnknown(
          data['content_item_id']!,
          _contentItemIdMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_contentItemIdMeta);
    }
    if (data.containsKey('furthest_position_ms')) {
      context.handle(
        _furthestPositionMsMeta,
        furthestPositionMs.isAcceptableOrUnknown(
          data['furthest_position_ms']!,
          _furthestPositionMsMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_furthestPositionMsMeta);
    }
    if (data.containsKey('watched_ms')) {
      context.handle(
        _watchedMsMeta,
        watchedMs.isAcceptableOrUnknown(data['watched_ms']!, _watchedMsMeta),
      );
    } else if (isInserting) {
      context.missing(_watchedMsMeta);
    }
    if (data.containsKey('completed_at')) {
      context.handle(
        _completedAtMeta,
        completedAt.isAcceptableOrUnknown(
          data['completed_at']!,
          _completedAtMeta,
        ),
      );
    }
    if (data.containsKey('score_percent')) {
      context.handle(
        _scorePercentMeta,
        scorePercent.isAcceptableOrUnknown(
          data['score_percent']!,
          _scorePercentMeta,
        ),
      );
    }
    if (data.containsKey('attempts')) {
      context.handle(
        _attemptsMeta,
        attempts.isAcceptableOrUnknown(data['attempts']!, _attemptsMeta),
      );
    } else if (isInserting) {
      context.missing(_attemptsMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('sync_epoch')) {
      context.handle(
        _syncEpochMeta,
        syncEpoch.isAcceptableOrUnknown(data['sync_epoch']!, _syncEpochMeta),
      );
    } else if (isInserting) {
      context.missing(_syncEpochMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalContentProgress map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalContentProgress(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      studentId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}student_id'],
      )!,
      contentItemId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}content_item_id'],
      )!,
      furthestPositionMs: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}furthest_position_ms'],
      )!,
      watchedMs: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}watched_ms'],
      )!,
      completedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}completed_at'],
      ),
      scorePercent: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}score_percent'],
      ),
      attempts: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}attempts'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}updated_at'],
      )!,
      syncEpoch: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sync_epoch'],
      )!,
    );
  }

  @override
  $ContentProgressRowsTable createAlias(String alias) {
    return $ContentProgressRowsTable(attachedDatabase, alias);
  }
}

class LocalContentProgress extends DataClass
    implements Insertable<LocalContentProgress> {
  final String id;
  final String studentId;
  final String contentItemId;
  final int furthestPositionMs;
  final int watchedMs;
  final String? completedAt;
  final int? scorePercent;
  final int attempts;
  final String updatedAt;
  final int syncEpoch;
  const LocalContentProgress({
    required this.id,
    required this.studentId,
    required this.contentItemId,
    required this.furthestPositionMs,
    required this.watchedMs,
    this.completedAt,
    this.scorePercent,
    required this.attempts,
    required this.updatedAt,
    required this.syncEpoch,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['student_id'] = Variable<String>(studentId);
    map['content_item_id'] = Variable<String>(contentItemId);
    map['furthest_position_ms'] = Variable<int>(furthestPositionMs);
    map['watched_ms'] = Variable<int>(watchedMs);
    if (!nullToAbsent || completedAt != null) {
      map['completed_at'] = Variable<String>(completedAt);
    }
    if (!nullToAbsent || scorePercent != null) {
      map['score_percent'] = Variable<int>(scorePercent);
    }
    map['attempts'] = Variable<int>(attempts);
    map['updated_at'] = Variable<String>(updatedAt);
    map['sync_epoch'] = Variable<int>(syncEpoch);
    return map;
  }

  ContentProgressRowsCompanion toCompanion(bool nullToAbsent) {
    return ContentProgressRowsCompanion(
      id: Value(id),
      studentId: Value(studentId),
      contentItemId: Value(contentItemId),
      furthestPositionMs: Value(furthestPositionMs),
      watchedMs: Value(watchedMs),
      completedAt: completedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(completedAt),
      scorePercent: scorePercent == null && nullToAbsent
          ? const Value.absent()
          : Value(scorePercent),
      attempts: Value(attempts),
      updatedAt: Value(updatedAt),
      syncEpoch: Value(syncEpoch),
    );
  }

  factory LocalContentProgress.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalContentProgress(
      id: serializer.fromJson<String>(json['id']),
      studentId: serializer.fromJson<String>(json['studentId']),
      contentItemId: serializer.fromJson<String>(json['contentItemId']),
      furthestPositionMs: serializer.fromJson<int>(json['furthestPositionMs']),
      watchedMs: serializer.fromJson<int>(json['watchedMs']),
      completedAt: serializer.fromJson<String?>(json['completedAt']),
      scorePercent: serializer.fromJson<int?>(json['scorePercent']),
      attempts: serializer.fromJson<int>(json['attempts']),
      updatedAt: serializer.fromJson<String>(json['updatedAt']),
      syncEpoch: serializer.fromJson<int>(json['syncEpoch']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'studentId': serializer.toJson<String>(studentId),
      'contentItemId': serializer.toJson<String>(contentItemId),
      'furthestPositionMs': serializer.toJson<int>(furthestPositionMs),
      'watchedMs': serializer.toJson<int>(watchedMs),
      'completedAt': serializer.toJson<String?>(completedAt),
      'scorePercent': serializer.toJson<int?>(scorePercent),
      'attempts': serializer.toJson<int>(attempts),
      'updatedAt': serializer.toJson<String>(updatedAt),
      'syncEpoch': serializer.toJson<int>(syncEpoch),
    };
  }

  LocalContentProgress copyWith({
    String? id,
    String? studentId,
    String? contentItemId,
    int? furthestPositionMs,
    int? watchedMs,
    Value<String?> completedAt = const Value.absent(),
    Value<int?> scorePercent = const Value.absent(),
    int? attempts,
    String? updatedAt,
    int? syncEpoch,
  }) => LocalContentProgress(
    id: id ?? this.id,
    studentId: studentId ?? this.studentId,
    contentItemId: contentItemId ?? this.contentItemId,
    furthestPositionMs: furthestPositionMs ?? this.furthestPositionMs,
    watchedMs: watchedMs ?? this.watchedMs,
    completedAt: completedAt.present ? completedAt.value : this.completedAt,
    scorePercent: scorePercent.present ? scorePercent.value : this.scorePercent,
    attempts: attempts ?? this.attempts,
    updatedAt: updatedAt ?? this.updatedAt,
    syncEpoch: syncEpoch ?? this.syncEpoch,
  );
  LocalContentProgress copyWithCompanion(ContentProgressRowsCompanion data) {
    return LocalContentProgress(
      id: data.id.present ? data.id.value : this.id,
      studentId: data.studentId.present ? data.studentId.value : this.studentId,
      contentItemId: data.contentItemId.present
          ? data.contentItemId.value
          : this.contentItemId,
      furthestPositionMs: data.furthestPositionMs.present
          ? data.furthestPositionMs.value
          : this.furthestPositionMs,
      watchedMs: data.watchedMs.present ? data.watchedMs.value : this.watchedMs,
      completedAt: data.completedAt.present
          ? data.completedAt.value
          : this.completedAt,
      scorePercent: data.scorePercent.present
          ? data.scorePercent.value
          : this.scorePercent,
      attempts: data.attempts.present ? data.attempts.value : this.attempts,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      syncEpoch: data.syncEpoch.present ? data.syncEpoch.value : this.syncEpoch,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalContentProgress(')
          ..write('id: $id, ')
          ..write('studentId: $studentId, ')
          ..write('contentItemId: $contentItemId, ')
          ..write('furthestPositionMs: $furthestPositionMs, ')
          ..write('watchedMs: $watchedMs, ')
          ..write('completedAt: $completedAt, ')
          ..write('scorePercent: $scorePercent, ')
          ..write('attempts: $attempts, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    studentId,
    contentItemId,
    furthestPositionMs,
    watchedMs,
    completedAt,
    scorePercent,
    attempts,
    updatedAt,
    syncEpoch,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalContentProgress &&
          other.id == this.id &&
          other.studentId == this.studentId &&
          other.contentItemId == this.contentItemId &&
          other.furthestPositionMs == this.furthestPositionMs &&
          other.watchedMs == this.watchedMs &&
          other.completedAt == this.completedAt &&
          other.scorePercent == this.scorePercent &&
          other.attempts == this.attempts &&
          other.updatedAt == this.updatedAt &&
          other.syncEpoch == this.syncEpoch);
}

class ContentProgressRowsCompanion
    extends UpdateCompanion<LocalContentProgress> {
  final Value<String> id;
  final Value<String> studentId;
  final Value<String> contentItemId;
  final Value<int> furthestPositionMs;
  final Value<int> watchedMs;
  final Value<String?> completedAt;
  final Value<int?> scorePercent;
  final Value<int> attempts;
  final Value<String> updatedAt;
  final Value<int> syncEpoch;
  final Value<int> rowid;
  const ContentProgressRowsCompanion({
    this.id = const Value.absent(),
    this.studentId = const Value.absent(),
    this.contentItemId = const Value.absent(),
    this.furthestPositionMs = const Value.absent(),
    this.watchedMs = const Value.absent(),
    this.completedAt = const Value.absent(),
    this.scorePercent = const Value.absent(),
    this.attempts = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.syncEpoch = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  ContentProgressRowsCompanion.insert({
    required String id,
    required String studentId,
    required String contentItemId,
    required int furthestPositionMs,
    required int watchedMs,
    this.completedAt = const Value.absent(),
    this.scorePercent = const Value.absent(),
    required int attempts,
    required String updatedAt,
    required int syncEpoch,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       studentId = Value(studentId),
       contentItemId = Value(contentItemId),
       furthestPositionMs = Value(furthestPositionMs),
       watchedMs = Value(watchedMs),
       attempts = Value(attempts),
       updatedAt = Value(updatedAt),
       syncEpoch = Value(syncEpoch);
  static Insertable<LocalContentProgress> custom({
    Expression<String>? id,
    Expression<String>? studentId,
    Expression<String>? contentItemId,
    Expression<int>? furthestPositionMs,
    Expression<int>? watchedMs,
    Expression<String>? completedAt,
    Expression<int>? scorePercent,
    Expression<int>? attempts,
    Expression<String>? updatedAt,
    Expression<int>? syncEpoch,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (studentId != null) 'student_id': studentId,
      if (contentItemId != null) 'content_item_id': contentItemId,
      if (furthestPositionMs != null)
        'furthest_position_ms': furthestPositionMs,
      if (watchedMs != null) 'watched_ms': watchedMs,
      if (completedAt != null) 'completed_at': completedAt,
      if (scorePercent != null) 'score_percent': scorePercent,
      if (attempts != null) 'attempts': attempts,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (syncEpoch != null) 'sync_epoch': syncEpoch,
      if (rowid != null) 'rowid': rowid,
    });
  }

  ContentProgressRowsCompanion copyWith({
    Value<String>? id,
    Value<String>? studentId,
    Value<String>? contentItemId,
    Value<int>? furthestPositionMs,
    Value<int>? watchedMs,
    Value<String?>? completedAt,
    Value<int?>? scorePercent,
    Value<int>? attempts,
    Value<String>? updatedAt,
    Value<int>? syncEpoch,
    Value<int>? rowid,
  }) {
    return ContentProgressRowsCompanion(
      id: id ?? this.id,
      studentId: studentId ?? this.studentId,
      contentItemId: contentItemId ?? this.contentItemId,
      furthestPositionMs: furthestPositionMs ?? this.furthestPositionMs,
      watchedMs: watchedMs ?? this.watchedMs,
      completedAt: completedAt ?? this.completedAt,
      scorePercent: scorePercent ?? this.scorePercent,
      attempts: attempts ?? this.attempts,
      updatedAt: updatedAt ?? this.updatedAt,
      syncEpoch: syncEpoch ?? this.syncEpoch,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (studentId.present) {
      map['student_id'] = Variable<String>(studentId.value);
    }
    if (contentItemId.present) {
      map['content_item_id'] = Variable<String>(contentItemId.value);
    }
    if (furthestPositionMs.present) {
      map['furthest_position_ms'] = Variable<int>(furthestPositionMs.value);
    }
    if (watchedMs.present) {
      map['watched_ms'] = Variable<int>(watchedMs.value);
    }
    if (completedAt.present) {
      map['completed_at'] = Variable<String>(completedAt.value);
    }
    if (scorePercent.present) {
      map['score_percent'] = Variable<int>(scorePercent.value);
    }
    if (attempts.present) {
      map['attempts'] = Variable<int>(attempts.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<String>(updatedAt.value);
    }
    if (syncEpoch.present) {
      map['sync_epoch'] = Variable<int>(syncEpoch.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('ContentProgressRowsCompanion(')
          ..write('id: $id, ')
          ..write('studentId: $studentId, ')
          ..write('contentItemId: $contentItemId, ')
          ..write('furthestPositionMs: $furthestPositionMs, ')
          ..write('watchedMs: $watchedMs, ')
          ..write('completedAt: $completedAt, ')
          ..write('scorePercent: $scorePercent, ')
          ..write('attempts: $attempts, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncEpoch: $syncEpoch, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $SyncStatesTable extends SyncStates
    with TableInfo<$SyncStatesTable, SyncStateRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $SyncStatesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _feedMeta = const VerificationMeta('feed');
  @override
  late final GeneratedColumn<String> feed = GeneratedColumn<String>(
    'feed',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _cursorMeta = const VerificationMeta('cursor');
  @override
  late final GeneratedColumn<String> cursor = GeneratedColumn<String>(
    'cursor',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _epochMeta = const VerificationMeta('epoch');
  @override
  late final GeneratedColumn<int> epoch = GeneratedColumn<int>(
    'epoch',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _resettingMeta = const VerificationMeta(
    'resetting',
  );
  @override
  late final GeneratedColumn<bool> resetting = GeneratedColumn<bool>(
    'resetting',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("resetting" IN (0, 1))',
    ),
    defaultValue: const Constant(false),
  );
  static const VerificationMeta _deniedMeta = const VerificationMeta('denied');
  @override
  late final GeneratedColumn<bool> denied = GeneratedColumn<bool>(
    'denied',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("denied" IN (0, 1))',
    ),
    defaultValue: const Constant(false),
  );
  static const VerificationMeta _lastPulledAtMeta = const VerificationMeta(
    'lastPulledAt',
  );
  @override
  late final GeneratedColumn<DateTime> lastPulledAt = GeneratedColumn<DateTime>(
    'last_pulled_at',
    aliasedName,
    true,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _currentAtMeta = const VerificationMeta(
    'currentAt',
  );
  @override
  late final GeneratedColumn<DateTime> currentAt = GeneratedColumn<DateTime>(
    'current_at',
    aliasedName,
    true,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _lastErrorMeta = const VerificationMeta(
    'lastError',
  );
  @override
  late final GeneratedColumn<String> lastError = GeneratedColumn<String>(
    'last_error',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    feed,
    cursor,
    epoch,
    resetting,
    denied,
    lastPulledAt,
    currentAt,
    lastError,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'sync_states';
  @override
  VerificationContext validateIntegrity(
    Insertable<SyncStateRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('feed')) {
      context.handle(
        _feedMeta,
        feed.isAcceptableOrUnknown(data['feed']!, _feedMeta),
      );
    } else if (isInserting) {
      context.missing(_feedMeta);
    }
    if (data.containsKey('cursor')) {
      context.handle(
        _cursorMeta,
        cursor.isAcceptableOrUnknown(data['cursor']!, _cursorMeta),
      );
    }
    if (data.containsKey('epoch')) {
      context.handle(
        _epochMeta,
        epoch.isAcceptableOrUnknown(data['epoch']!, _epochMeta),
      );
    }
    if (data.containsKey('resetting')) {
      context.handle(
        _resettingMeta,
        resetting.isAcceptableOrUnknown(data['resetting']!, _resettingMeta),
      );
    }
    if (data.containsKey('denied')) {
      context.handle(
        _deniedMeta,
        denied.isAcceptableOrUnknown(data['denied']!, _deniedMeta),
      );
    }
    if (data.containsKey('last_pulled_at')) {
      context.handle(
        _lastPulledAtMeta,
        lastPulledAt.isAcceptableOrUnknown(
          data['last_pulled_at']!,
          _lastPulledAtMeta,
        ),
      );
    }
    if (data.containsKey('current_at')) {
      context.handle(
        _currentAtMeta,
        currentAt.isAcceptableOrUnknown(data['current_at']!, _currentAtMeta),
      );
    }
    if (data.containsKey('last_error')) {
      context.handle(
        _lastErrorMeta,
        lastError.isAcceptableOrUnknown(data['last_error']!, _lastErrorMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {feed};
  @override
  SyncStateRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return SyncStateRow(
      feed: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}feed'],
      )!,
      cursor: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}cursor'],
      ),
      epoch: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}epoch'],
      )!,
      resetting: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}resetting'],
      )!,
      denied: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}denied'],
      )!,
      lastPulledAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}last_pulled_at'],
      ),
      currentAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}current_at'],
      ),
      lastError: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}last_error'],
      ),
    );
  }

  @override
  $SyncStatesTable createAlias(String alias) {
    return $SyncStatesTable(attachedDatabase, alias);
  }
}

class SyncStateRow extends DataClass implements Insertable<SyncStateRow> {
  /// The feed's name for the table: `students`, `attendance-marks`, ...
  final String feed;

  /// The `next` of the last page applied, exactly as served. Opaque: the
  /// phone never looks inside it. Null before the first pull and after the
  /// server refused one (400), which starts the table over.
  final String? cursor;

  /// Bumped by every page with `reset: true`. Rows are stamped with it.
  final int epoch;

  /// A restart is under way: its pages are arriving, and when the last one
  /// does, rows on an older epoch are deleted.
  final bool resetting;

  /// The server said 403 - this person may not read the table. Its rows were
  /// dropped. Asked again on the next pull, because a grant can come back.
  final bool denied;

  /// When a page was last applied.
  final DateTime? lastPulledAt;

  /// When the table was last current (a page with `hasMore: false`).
  final DateTime? currentAt;

  /// What went wrong last, for the debug screen. Cleared by the next page.
  final String? lastError;
  const SyncStateRow({
    required this.feed,
    this.cursor,
    required this.epoch,
    required this.resetting,
    required this.denied,
    this.lastPulledAt,
    this.currentAt,
    this.lastError,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['feed'] = Variable<String>(feed);
    if (!nullToAbsent || cursor != null) {
      map['cursor'] = Variable<String>(cursor);
    }
    map['epoch'] = Variable<int>(epoch);
    map['resetting'] = Variable<bool>(resetting);
    map['denied'] = Variable<bool>(denied);
    if (!nullToAbsent || lastPulledAt != null) {
      map['last_pulled_at'] = Variable<DateTime>(lastPulledAt);
    }
    if (!nullToAbsent || currentAt != null) {
      map['current_at'] = Variable<DateTime>(currentAt);
    }
    if (!nullToAbsent || lastError != null) {
      map['last_error'] = Variable<String>(lastError);
    }
    return map;
  }

  SyncStatesCompanion toCompanion(bool nullToAbsent) {
    return SyncStatesCompanion(
      feed: Value(feed),
      cursor: cursor == null && nullToAbsent
          ? const Value.absent()
          : Value(cursor),
      epoch: Value(epoch),
      resetting: Value(resetting),
      denied: Value(denied),
      lastPulledAt: lastPulledAt == null && nullToAbsent
          ? const Value.absent()
          : Value(lastPulledAt),
      currentAt: currentAt == null && nullToAbsent
          ? const Value.absent()
          : Value(currentAt),
      lastError: lastError == null && nullToAbsent
          ? const Value.absent()
          : Value(lastError),
    );
  }

  factory SyncStateRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return SyncStateRow(
      feed: serializer.fromJson<String>(json['feed']),
      cursor: serializer.fromJson<String?>(json['cursor']),
      epoch: serializer.fromJson<int>(json['epoch']),
      resetting: serializer.fromJson<bool>(json['resetting']),
      denied: serializer.fromJson<bool>(json['denied']),
      lastPulledAt: serializer.fromJson<DateTime?>(json['lastPulledAt']),
      currentAt: serializer.fromJson<DateTime?>(json['currentAt']),
      lastError: serializer.fromJson<String?>(json['lastError']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'feed': serializer.toJson<String>(feed),
      'cursor': serializer.toJson<String?>(cursor),
      'epoch': serializer.toJson<int>(epoch),
      'resetting': serializer.toJson<bool>(resetting),
      'denied': serializer.toJson<bool>(denied),
      'lastPulledAt': serializer.toJson<DateTime?>(lastPulledAt),
      'currentAt': serializer.toJson<DateTime?>(currentAt),
      'lastError': serializer.toJson<String?>(lastError),
    };
  }

  SyncStateRow copyWith({
    String? feed,
    Value<String?> cursor = const Value.absent(),
    int? epoch,
    bool? resetting,
    bool? denied,
    Value<DateTime?> lastPulledAt = const Value.absent(),
    Value<DateTime?> currentAt = const Value.absent(),
    Value<String?> lastError = const Value.absent(),
  }) => SyncStateRow(
    feed: feed ?? this.feed,
    cursor: cursor.present ? cursor.value : this.cursor,
    epoch: epoch ?? this.epoch,
    resetting: resetting ?? this.resetting,
    denied: denied ?? this.denied,
    lastPulledAt: lastPulledAt.present ? lastPulledAt.value : this.lastPulledAt,
    currentAt: currentAt.present ? currentAt.value : this.currentAt,
    lastError: lastError.present ? lastError.value : this.lastError,
  );
  SyncStateRow copyWithCompanion(SyncStatesCompanion data) {
    return SyncStateRow(
      feed: data.feed.present ? data.feed.value : this.feed,
      cursor: data.cursor.present ? data.cursor.value : this.cursor,
      epoch: data.epoch.present ? data.epoch.value : this.epoch,
      resetting: data.resetting.present ? data.resetting.value : this.resetting,
      denied: data.denied.present ? data.denied.value : this.denied,
      lastPulledAt: data.lastPulledAt.present
          ? data.lastPulledAt.value
          : this.lastPulledAt,
      currentAt: data.currentAt.present ? data.currentAt.value : this.currentAt,
      lastError: data.lastError.present ? data.lastError.value : this.lastError,
    );
  }

  @override
  String toString() {
    return (StringBuffer('SyncStateRow(')
          ..write('feed: $feed, ')
          ..write('cursor: $cursor, ')
          ..write('epoch: $epoch, ')
          ..write('resetting: $resetting, ')
          ..write('denied: $denied, ')
          ..write('lastPulledAt: $lastPulledAt, ')
          ..write('currentAt: $currentAt, ')
          ..write('lastError: $lastError')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    feed,
    cursor,
    epoch,
    resetting,
    denied,
    lastPulledAt,
    currentAt,
    lastError,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is SyncStateRow &&
          other.feed == this.feed &&
          other.cursor == this.cursor &&
          other.epoch == this.epoch &&
          other.resetting == this.resetting &&
          other.denied == this.denied &&
          other.lastPulledAt == this.lastPulledAt &&
          other.currentAt == this.currentAt &&
          other.lastError == this.lastError);
}

class SyncStatesCompanion extends UpdateCompanion<SyncStateRow> {
  final Value<String> feed;
  final Value<String?> cursor;
  final Value<int> epoch;
  final Value<bool> resetting;
  final Value<bool> denied;
  final Value<DateTime?> lastPulledAt;
  final Value<DateTime?> currentAt;
  final Value<String?> lastError;
  final Value<int> rowid;
  const SyncStatesCompanion({
    this.feed = const Value.absent(),
    this.cursor = const Value.absent(),
    this.epoch = const Value.absent(),
    this.resetting = const Value.absent(),
    this.denied = const Value.absent(),
    this.lastPulledAt = const Value.absent(),
    this.currentAt = const Value.absent(),
    this.lastError = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  SyncStatesCompanion.insert({
    required String feed,
    this.cursor = const Value.absent(),
    this.epoch = const Value.absent(),
    this.resetting = const Value.absent(),
    this.denied = const Value.absent(),
    this.lastPulledAt = const Value.absent(),
    this.currentAt = const Value.absent(),
    this.lastError = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : feed = Value(feed);
  static Insertable<SyncStateRow> custom({
    Expression<String>? feed,
    Expression<String>? cursor,
    Expression<int>? epoch,
    Expression<bool>? resetting,
    Expression<bool>? denied,
    Expression<DateTime>? lastPulledAt,
    Expression<DateTime>? currentAt,
    Expression<String>? lastError,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (feed != null) 'feed': feed,
      if (cursor != null) 'cursor': cursor,
      if (epoch != null) 'epoch': epoch,
      if (resetting != null) 'resetting': resetting,
      if (denied != null) 'denied': denied,
      if (lastPulledAt != null) 'last_pulled_at': lastPulledAt,
      if (currentAt != null) 'current_at': currentAt,
      if (lastError != null) 'last_error': lastError,
      if (rowid != null) 'rowid': rowid,
    });
  }

  SyncStatesCompanion copyWith({
    Value<String>? feed,
    Value<String?>? cursor,
    Value<int>? epoch,
    Value<bool>? resetting,
    Value<bool>? denied,
    Value<DateTime?>? lastPulledAt,
    Value<DateTime?>? currentAt,
    Value<String?>? lastError,
    Value<int>? rowid,
  }) {
    return SyncStatesCompanion(
      feed: feed ?? this.feed,
      cursor: cursor ?? this.cursor,
      epoch: epoch ?? this.epoch,
      resetting: resetting ?? this.resetting,
      denied: denied ?? this.denied,
      lastPulledAt: lastPulledAt ?? this.lastPulledAt,
      currentAt: currentAt ?? this.currentAt,
      lastError: lastError ?? this.lastError,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (feed.present) {
      map['feed'] = Variable<String>(feed.value);
    }
    if (cursor.present) {
      map['cursor'] = Variable<String>(cursor.value);
    }
    if (epoch.present) {
      map['epoch'] = Variable<int>(epoch.value);
    }
    if (resetting.present) {
      map['resetting'] = Variable<bool>(resetting.value);
    }
    if (denied.present) {
      map['denied'] = Variable<bool>(denied.value);
    }
    if (lastPulledAt.present) {
      map['last_pulled_at'] = Variable<DateTime>(lastPulledAt.value);
    }
    if (currentAt.present) {
      map['current_at'] = Variable<DateTime>(currentAt.value);
    }
    if (lastError.present) {
      map['last_error'] = Variable<String>(lastError.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('SyncStatesCompanion(')
          ..write('feed: $feed, ')
          ..write('cursor: $cursor, ')
          ..write('epoch: $epoch, ')
          ..write('resetting: $resetting, ')
          ..write('denied: $denied, ')
          ..write('lastPulledAt: $lastPulledAt, ')
          ..write('currentAt: $currentAt, ')
          ..write('lastError: $lastError, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $OutboxEntriesTable extends OutboxEntries
    with TableInfo<$OutboxEntriesTable, OutboxEntry> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $OutboxEntriesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<int> id = GeneratedColumn<int>(
    'id',
    aliasedName,
    false,
    hasAutoIncrement: true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'PRIMARY KEY AUTOINCREMENT',
    ),
  );
  static const VerificationMeta _kindMeta = const VerificationMeta('kind');
  @override
  late final GeneratedColumn<String> kind = GeneratedColumn<String>(
    'kind',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _entityMeta = const VerificationMeta('entity');
  @override
  late final GeneratedColumn<String> entity = GeneratedColumn<String>(
    'entity',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _idempotencyKeyMeta = const VerificationMeta(
    'idempotencyKey',
  );
  @override
  late final GeneratedColumn<String> idempotencyKey = GeneratedColumn<String>(
    'idempotency_key',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways('UNIQUE'),
  );
  static const VerificationMeta _payloadMeta = const VerificationMeta(
    'payload',
  );
  @override
  late final GeneratedColumn<String> payload = GeneratedColumn<String>(
    'payload',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _clientTsMeta = const VerificationMeta(
    'clientTs',
  );
  @override
  late final GeneratedColumn<String> clientTs = GeneratedColumn<String>(
    'client_ts',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta(
    'createdAt',
  );
  @override
  late final GeneratedColumn<DateTime> createdAt = GeneratedColumn<DateTime>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<DateTime> updatedAt = GeneratedColumn<DateTime>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  late final GeneratedColumnWithTypeConverter<OutboxState, String> state =
      GeneratedColumn<String>(
        'state',
        aliasedName,
        false,
        type: DriftSqlType.string,
        requiredDuringInsert: true,
      ).withConverter<OutboxState>($OutboxEntriesTable.$converterstate);
  static const VerificationMeta _attemptsMeta = const VerificationMeta(
    'attempts',
  );
  @override
  late final GeneratedColumn<int> attempts = GeneratedColumn<int>(
    'attempts',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _soloMeta = const VerificationMeta('solo');
  @override
  late final GeneratedColumn<bool> solo = GeneratedColumn<bool>(
    'solo',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("solo" IN (0, 1))',
    ),
    defaultValue: const Constant(false),
  );
  static const VerificationMeta _lastErrorMeta = const VerificationMeta(
    'lastError',
  );
  @override
  late final GeneratedColumn<String> lastError = GeneratedColumn<String>(
    'last_error',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    kind,
    entity,
    idempotencyKey,
    payload,
    clientTs,
    createdAt,
    updatedAt,
    state,
    attempts,
    solo,
    lastError,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'outbox';
  @override
  VerificationContext validateIntegrity(
    Insertable<OutboxEntry> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    }
    if (data.containsKey('kind')) {
      context.handle(
        _kindMeta,
        kind.isAcceptableOrUnknown(data['kind']!, _kindMeta),
      );
    } else if (isInserting) {
      context.missing(_kindMeta);
    }
    if (data.containsKey('entity')) {
      context.handle(
        _entityMeta,
        entity.isAcceptableOrUnknown(data['entity']!, _entityMeta),
      );
    } else if (isInserting) {
      context.missing(_entityMeta);
    }
    if (data.containsKey('idempotency_key')) {
      context.handle(
        _idempotencyKeyMeta,
        idempotencyKey.isAcceptableOrUnknown(
          data['idempotency_key']!,
          _idempotencyKeyMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_idempotencyKeyMeta);
    }
    if (data.containsKey('payload')) {
      context.handle(
        _payloadMeta,
        payload.isAcceptableOrUnknown(data['payload']!, _payloadMeta),
      );
    } else if (isInserting) {
      context.missing(_payloadMeta);
    }
    if (data.containsKey('client_ts')) {
      context.handle(
        _clientTsMeta,
        clientTs.isAcceptableOrUnknown(data['client_ts']!, _clientTsMeta),
      );
    } else if (isInserting) {
      context.missing(_clientTsMeta);
    }
    if (data.containsKey('created_at')) {
      context.handle(
        _createdAtMeta,
        createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta),
      );
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('attempts')) {
      context.handle(
        _attemptsMeta,
        attempts.isAcceptableOrUnknown(data['attempts']!, _attemptsMeta),
      );
    }
    if (data.containsKey('solo')) {
      context.handle(
        _soloMeta,
        solo.isAcceptableOrUnknown(data['solo']!, _soloMeta),
      );
    }
    if (data.containsKey('last_error')) {
      context.handle(
        _lastErrorMeta,
        lastError.isAcceptableOrUnknown(data['last_error']!, _lastErrorMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  OutboxEntry map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return OutboxEntry(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}id'],
      )!,
      kind: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}kind'],
      )!,
      entity: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}entity'],
      )!,
      idempotencyKey: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}idempotency_key'],
      )!,
      payload: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}payload'],
      )!,
      clientTs: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}client_ts'],
      )!,
      createdAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}created_at'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}updated_at'],
      )!,
      state: $OutboxEntriesTable.$converterstate.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}state'],
        )!,
      ),
      attempts: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}attempts'],
      )!,
      solo: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}solo'],
      )!,
      lastError: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}last_error'],
      ),
    );
  }

  @override
  $OutboxEntriesTable createAlias(String alias) {
    return $OutboxEntriesTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<OutboxState, String, String> $converterstate =
      const EnumNameConverter<OutboxState>(OutboxState.values);
}

class OutboxEntry extends DataClass implements Insertable<OutboxEntry> {
  /// Also the order: within one [entity], entries are sent in id order, one
  /// at a time.
  final int id;

  /// What it is, which decides who sends it: `attendance.mark`, `chat.send`,
  /// `learn.progress`.
  final String kind;

  /// What it changes. Two entries for one entity are never in flight
  /// together, and never overtake each other: a register corrected twice
  /// lands as corrected twice, in that order.
  final String entity;

  /// Minted on the phone when the change was made, and sent unchanged on
  /// every retry. Unique, so the same change is never queued twice.
  final String idempotencyKey;

  /// The request's own fields, as JSON. No secrets: the token is added when
  /// it is sent.
  final String payload;

  /// When the person made the change, by the phone's clock (ISO 8601, UTC),
  /// exactly as sent. The server records it and orders nothing by it.
  final String clientTs;
  final DateTime createdAt;
  final DateTime updatedAt;
  final OutboxState state;

  /// Answers from the server that were failures (5xx, 429, an unreadable
  /// body). No answer at all - offline - does not count: a week without
  /// signal is not a week of failures.
  final int attempts;

  /// Send on its own. Set when a batch was refused whole, so the entry the
  /// server objects to can be told from the ones it would have taken.
  final bool solo;

  /// Why it is failed or in conflict, in a word the screens map to a
  /// sentence: `forbidden (403)`, `outranked`, `not accepted`.
  final String? lastError;
  const OutboxEntry({
    required this.id,
    required this.kind,
    required this.entity,
    required this.idempotencyKey,
    required this.payload,
    required this.clientTs,
    required this.createdAt,
    required this.updatedAt,
    required this.state,
    required this.attempts,
    required this.solo,
    this.lastError,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<int>(id);
    map['kind'] = Variable<String>(kind);
    map['entity'] = Variable<String>(entity);
    map['idempotency_key'] = Variable<String>(idempotencyKey);
    map['payload'] = Variable<String>(payload);
    map['client_ts'] = Variable<String>(clientTs);
    map['created_at'] = Variable<DateTime>(createdAt);
    map['updated_at'] = Variable<DateTime>(updatedAt);
    {
      map['state'] = Variable<String>(
        $OutboxEntriesTable.$converterstate.toSql(state),
      );
    }
    map['attempts'] = Variable<int>(attempts);
    map['solo'] = Variable<bool>(solo);
    if (!nullToAbsent || lastError != null) {
      map['last_error'] = Variable<String>(lastError);
    }
    return map;
  }

  OutboxEntriesCompanion toCompanion(bool nullToAbsent) {
    return OutboxEntriesCompanion(
      id: Value(id),
      kind: Value(kind),
      entity: Value(entity),
      idempotencyKey: Value(idempotencyKey),
      payload: Value(payload),
      clientTs: Value(clientTs),
      createdAt: Value(createdAt),
      updatedAt: Value(updatedAt),
      state: Value(state),
      attempts: Value(attempts),
      solo: Value(solo),
      lastError: lastError == null && nullToAbsent
          ? const Value.absent()
          : Value(lastError),
    );
  }

  factory OutboxEntry.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return OutboxEntry(
      id: serializer.fromJson<int>(json['id']),
      kind: serializer.fromJson<String>(json['kind']),
      entity: serializer.fromJson<String>(json['entity']),
      idempotencyKey: serializer.fromJson<String>(json['idempotencyKey']),
      payload: serializer.fromJson<String>(json['payload']),
      clientTs: serializer.fromJson<String>(json['clientTs']),
      createdAt: serializer.fromJson<DateTime>(json['createdAt']),
      updatedAt: serializer.fromJson<DateTime>(json['updatedAt']),
      state: $OutboxEntriesTable.$converterstate.fromJson(
        serializer.fromJson<String>(json['state']),
      ),
      attempts: serializer.fromJson<int>(json['attempts']),
      solo: serializer.fromJson<bool>(json['solo']),
      lastError: serializer.fromJson<String?>(json['lastError']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<int>(id),
      'kind': serializer.toJson<String>(kind),
      'entity': serializer.toJson<String>(entity),
      'idempotencyKey': serializer.toJson<String>(idempotencyKey),
      'payload': serializer.toJson<String>(payload),
      'clientTs': serializer.toJson<String>(clientTs),
      'createdAt': serializer.toJson<DateTime>(createdAt),
      'updatedAt': serializer.toJson<DateTime>(updatedAt),
      'state': serializer.toJson<String>(
        $OutboxEntriesTable.$converterstate.toJson(state),
      ),
      'attempts': serializer.toJson<int>(attempts),
      'solo': serializer.toJson<bool>(solo),
      'lastError': serializer.toJson<String?>(lastError),
    };
  }

  OutboxEntry copyWith({
    int? id,
    String? kind,
    String? entity,
    String? idempotencyKey,
    String? payload,
    String? clientTs,
    DateTime? createdAt,
    DateTime? updatedAt,
    OutboxState? state,
    int? attempts,
    bool? solo,
    Value<String?> lastError = const Value.absent(),
  }) => OutboxEntry(
    id: id ?? this.id,
    kind: kind ?? this.kind,
    entity: entity ?? this.entity,
    idempotencyKey: idempotencyKey ?? this.idempotencyKey,
    payload: payload ?? this.payload,
    clientTs: clientTs ?? this.clientTs,
    createdAt: createdAt ?? this.createdAt,
    updatedAt: updatedAt ?? this.updatedAt,
    state: state ?? this.state,
    attempts: attempts ?? this.attempts,
    solo: solo ?? this.solo,
    lastError: lastError.present ? lastError.value : this.lastError,
  );
  OutboxEntry copyWithCompanion(OutboxEntriesCompanion data) {
    return OutboxEntry(
      id: data.id.present ? data.id.value : this.id,
      kind: data.kind.present ? data.kind.value : this.kind,
      entity: data.entity.present ? data.entity.value : this.entity,
      idempotencyKey: data.idempotencyKey.present
          ? data.idempotencyKey.value
          : this.idempotencyKey,
      payload: data.payload.present ? data.payload.value : this.payload,
      clientTs: data.clientTs.present ? data.clientTs.value : this.clientTs,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      state: data.state.present ? data.state.value : this.state,
      attempts: data.attempts.present ? data.attempts.value : this.attempts,
      solo: data.solo.present ? data.solo.value : this.solo,
      lastError: data.lastError.present ? data.lastError.value : this.lastError,
    );
  }

  @override
  String toString() {
    return (StringBuffer('OutboxEntry(')
          ..write('id: $id, ')
          ..write('kind: $kind, ')
          ..write('entity: $entity, ')
          ..write('idempotencyKey: $idempotencyKey, ')
          ..write('payload: $payload, ')
          ..write('clientTs: $clientTs, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('state: $state, ')
          ..write('attempts: $attempts, ')
          ..write('solo: $solo, ')
          ..write('lastError: $lastError')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    kind,
    entity,
    idempotencyKey,
    payload,
    clientTs,
    createdAt,
    updatedAt,
    state,
    attempts,
    solo,
    lastError,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is OutboxEntry &&
          other.id == this.id &&
          other.kind == this.kind &&
          other.entity == this.entity &&
          other.idempotencyKey == this.idempotencyKey &&
          other.payload == this.payload &&
          other.clientTs == this.clientTs &&
          other.createdAt == this.createdAt &&
          other.updatedAt == this.updatedAt &&
          other.state == this.state &&
          other.attempts == this.attempts &&
          other.solo == this.solo &&
          other.lastError == this.lastError);
}

class OutboxEntriesCompanion extends UpdateCompanion<OutboxEntry> {
  final Value<int> id;
  final Value<String> kind;
  final Value<String> entity;
  final Value<String> idempotencyKey;
  final Value<String> payload;
  final Value<String> clientTs;
  final Value<DateTime> createdAt;
  final Value<DateTime> updatedAt;
  final Value<OutboxState> state;
  final Value<int> attempts;
  final Value<bool> solo;
  final Value<String?> lastError;
  const OutboxEntriesCompanion({
    this.id = const Value.absent(),
    this.kind = const Value.absent(),
    this.entity = const Value.absent(),
    this.idempotencyKey = const Value.absent(),
    this.payload = const Value.absent(),
    this.clientTs = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.state = const Value.absent(),
    this.attempts = const Value.absent(),
    this.solo = const Value.absent(),
    this.lastError = const Value.absent(),
  });
  OutboxEntriesCompanion.insert({
    this.id = const Value.absent(),
    required String kind,
    required String entity,
    required String idempotencyKey,
    required String payload,
    required String clientTs,
    required DateTime createdAt,
    required DateTime updatedAt,
    required OutboxState state,
    this.attempts = const Value.absent(),
    this.solo = const Value.absent(),
    this.lastError = const Value.absent(),
  }) : kind = Value(kind),
       entity = Value(entity),
       idempotencyKey = Value(idempotencyKey),
       payload = Value(payload),
       clientTs = Value(clientTs),
       createdAt = Value(createdAt),
       updatedAt = Value(updatedAt),
       state = Value(state);
  static Insertable<OutboxEntry> custom({
    Expression<int>? id,
    Expression<String>? kind,
    Expression<String>? entity,
    Expression<String>? idempotencyKey,
    Expression<String>? payload,
    Expression<String>? clientTs,
    Expression<DateTime>? createdAt,
    Expression<DateTime>? updatedAt,
    Expression<String>? state,
    Expression<int>? attempts,
    Expression<bool>? solo,
    Expression<String>? lastError,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (kind != null) 'kind': kind,
      if (entity != null) 'entity': entity,
      if (idempotencyKey != null) 'idempotency_key': idempotencyKey,
      if (payload != null) 'payload': payload,
      if (clientTs != null) 'client_ts': clientTs,
      if (createdAt != null) 'created_at': createdAt,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (state != null) 'state': state,
      if (attempts != null) 'attempts': attempts,
      if (solo != null) 'solo': solo,
      if (lastError != null) 'last_error': lastError,
    });
  }

  OutboxEntriesCompanion copyWith({
    Value<int>? id,
    Value<String>? kind,
    Value<String>? entity,
    Value<String>? idempotencyKey,
    Value<String>? payload,
    Value<String>? clientTs,
    Value<DateTime>? createdAt,
    Value<DateTime>? updatedAt,
    Value<OutboxState>? state,
    Value<int>? attempts,
    Value<bool>? solo,
    Value<String?>? lastError,
  }) {
    return OutboxEntriesCompanion(
      id: id ?? this.id,
      kind: kind ?? this.kind,
      entity: entity ?? this.entity,
      idempotencyKey: idempotencyKey ?? this.idempotencyKey,
      payload: payload ?? this.payload,
      clientTs: clientTs ?? this.clientTs,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      state: state ?? this.state,
      attempts: attempts ?? this.attempts,
      solo: solo ?? this.solo,
      lastError: lastError ?? this.lastError,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<int>(id.value);
    }
    if (kind.present) {
      map['kind'] = Variable<String>(kind.value);
    }
    if (entity.present) {
      map['entity'] = Variable<String>(entity.value);
    }
    if (idempotencyKey.present) {
      map['idempotency_key'] = Variable<String>(idempotencyKey.value);
    }
    if (payload.present) {
      map['payload'] = Variable<String>(payload.value);
    }
    if (clientTs.present) {
      map['client_ts'] = Variable<String>(clientTs.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<DateTime>(createdAt.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<DateTime>(updatedAt.value);
    }
    if (state.present) {
      map['state'] = Variable<String>(
        $OutboxEntriesTable.$converterstate.toSql(state.value),
      );
    }
    if (attempts.present) {
      map['attempts'] = Variable<int>(attempts.value);
    }
    if (solo.present) {
      map['solo'] = Variable<bool>(solo.value);
    }
    if (lastError.present) {
      map['last_error'] = Variable<String>(lastError.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('OutboxEntriesCompanion(')
          ..write('id: $id, ')
          ..write('kind: $kind, ')
          ..write('entity: $entity, ')
          ..write('idempotencyKey: $idempotencyKey, ')
          ..write('payload: $payload, ')
          ..write('clientTs: $clientTs, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('state: $state, ')
          ..write('attempts: $attempts, ')
          ..write('solo: $solo, ')
          ..write('lastError: $lastError')
          ..write(')'))
        .toString();
  }
}

class $LessonTalliesTable extends LessonTallies
    with TableInfo<$LessonTalliesTable, LessonTallyRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $LessonTalliesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _studentIdMeta = const VerificationMeta(
    'studentId',
  );
  @override
  late final GeneratedColumn<String> studentId = GeneratedColumn<String>(
    'student_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _contentItemIdMeta = const VerificationMeta(
    'contentItemId',
  );
  @override
  late final GeneratedColumn<String> contentItemId = GeneratedColumn<String>(
    'content_item_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _furthestPositionMsMeta =
      const VerificationMeta('furthestPositionMs');
  @override
  late final GeneratedColumn<int> furthestPositionMs = GeneratedColumn<int>(
    'furthest_position_ms',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _watchedMsMeta = const VerificationMeta(
    'watchedMs',
  );
  @override
  late final GeneratedColumn<int> watchedMs = GeneratedColumn<int>(
    'watched_ms',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _completedMeta = const VerificationMeta(
    'completed',
  );
  @override
  late final GeneratedColumn<bool> completed = GeneratedColumn<bool>(
    'completed',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("completed" IN (0, 1))',
    ),
  );
  static const VerificationMeta _clientTsMeta = const VerificationMeta(
    'clientTs',
  );
  @override
  late final GeneratedColumn<String> clientTs = GeneratedColumn<String>(
    'client_ts',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _revMeta = const VerificationMeta('rev');
  @override
  late final GeneratedColumn<int> rev = GeneratedColumn<int>(
    'rev',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    studentId,
    contentItemId,
    furthestPositionMs,
    watchedMs,
    completed,
    clientTs,
    rev,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'lesson_tallies';
  @override
  VerificationContext validateIntegrity(
    Insertable<LessonTallyRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('student_id')) {
      context.handle(
        _studentIdMeta,
        studentId.isAcceptableOrUnknown(data['student_id']!, _studentIdMeta),
      );
    } else if (isInserting) {
      context.missing(_studentIdMeta);
    }
    if (data.containsKey('content_item_id')) {
      context.handle(
        _contentItemIdMeta,
        contentItemId.isAcceptableOrUnknown(
          data['content_item_id']!,
          _contentItemIdMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_contentItemIdMeta);
    }
    if (data.containsKey('furthest_position_ms')) {
      context.handle(
        _furthestPositionMsMeta,
        furthestPositionMs.isAcceptableOrUnknown(
          data['furthest_position_ms']!,
          _furthestPositionMsMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_furthestPositionMsMeta);
    }
    if (data.containsKey('watched_ms')) {
      context.handle(
        _watchedMsMeta,
        watchedMs.isAcceptableOrUnknown(data['watched_ms']!, _watchedMsMeta),
      );
    } else if (isInserting) {
      context.missing(_watchedMsMeta);
    }
    if (data.containsKey('completed')) {
      context.handle(
        _completedMeta,
        completed.isAcceptableOrUnknown(data['completed']!, _completedMeta),
      );
    } else if (isInserting) {
      context.missing(_completedMeta);
    }
    if (data.containsKey('client_ts')) {
      context.handle(
        _clientTsMeta,
        clientTs.isAcceptableOrUnknown(data['client_ts']!, _clientTsMeta),
      );
    } else if (isInserting) {
      context.missing(_clientTsMeta);
    }
    if (data.containsKey('rev')) {
      context.handle(
        _revMeta,
        rev.isAcceptableOrUnknown(data['rev']!, _revMeta),
      );
    } else if (isInserting) {
      context.missing(_revMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {studentId, contentItemId};
  @override
  LessonTallyRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LessonTallyRow(
      studentId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}student_id'],
      )!,
      contentItemId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}content_item_id'],
      )!,
      furthestPositionMs: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}furthest_position_ms'],
      )!,
      watchedMs: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}watched_ms'],
      )!,
      completed: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}completed'],
      )!,
      clientTs: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}client_ts'],
      )!,
      rev: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}rev'],
      )!,
    );
  }

  @override
  $LessonTalliesTable createAlias(String alias) {
    return $LessonTalliesTable(attachedDatabase, alias);
  }
}

class LessonTallyRow extends DataClass implements Insertable<LessonTallyRow> {
  final String studentId;
  final String contentItemId;
  final int furthestPositionMs;
  final int watchedMs;
  final bool completed;

  /// When this phone last added to it (ISO 8601, UTC).
  final String clientTs;

  /// Bumped on every change; the packet's idempotency key is made from it.
  final int rev;
  const LessonTallyRow({
    required this.studentId,
    required this.contentItemId,
    required this.furthestPositionMs,
    required this.watchedMs,
    required this.completed,
    required this.clientTs,
    required this.rev,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['student_id'] = Variable<String>(studentId);
    map['content_item_id'] = Variable<String>(contentItemId);
    map['furthest_position_ms'] = Variable<int>(furthestPositionMs);
    map['watched_ms'] = Variable<int>(watchedMs);
    map['completed'] = Variable<bool>(completed);
    map['client_ts'] = Variable<String>(clientTs);
    map['rev'] = Variable<int>(rev);
    return map;
  }

  LessonTalliesCompanion toCompanion(bool nullToAbsent) {
    return LessonTalliesCompanion(
      studentId: Value(studentId),
      contentItemId: Value(contentItemId),
      furthestPositionMs: Value(furthestPositionMs),
      watchedMs: Value(watchedMs),
      completed: Value(completed),
      clientTs: Value(clientTs),
      rev: Value(rev),
    );
  }

  factory LessonTallyRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LessonTallyRow(
      studentId: serializer.fromJson<String>(json['studentId']),
      contentItemId: serializer.fromJson<String>(json['contentItemId']),
      furthestPositionMs: serializer.fromJson<int>(json['furthestPositionMs']),
      watchedMs: serializer.fromJson<int>(json['watchedMs']),
      completed: serializer.fromJson<bool>(json['completed']),
      clientTs: serializer.fromJson<String>(json['clientTs']),
      rev: serializer.fromJson<int>(json['rev']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'studentId': serializer.toJson<String>(studentId),
      'contentItemId': serializer.toJson<String>(contentItemId),
      'furthestPositionMs': serializer.toJson<int>(furthestPositionMs),
      'watchedMs': serializer.toJson<int>(watchedMs),
      'completed': serializer.toJson<bool>(completed),
      'clientTs': serializer.toJson<String>(clientTs),
      'rev': serializer.toJson<int>(rev),
    };
  }

  LessonTallyRow copyWith({
    String? studentId,
    String? contentItemId,
    int? furthestPositionMs,
    int? watchedMs,
    bool? completed,
    String? clientTs,
    int? rev,
  }) => LessonTallyRow(
    studentId: studentId ?? this.studentId,
    contentItemId: contentItemId ?? this.contentItemId,
    furthestPositionMs: furthestPositionMs ?? this.furthestPositionMs,
    watchedMs: watchedMs ?? this.watchedMs,
    completed: completed ?? this.completed,
    clientTs: clientTs ?? this.clientTs,
    rev: rev ?? this.rev,
  );
  LessonTallyRow copyWithCompanion(LessonTalliesCompanion data) {
    return LessonTallyRow(
      studentId: data.studentId.present ? data.studentId.value : this.studentId,
      contentItemId: data.contentItemId.present
          ? data.contentItemId.value
          : this.contentItemId,
      furthestPositionMs: data.furthestPositionMs.present
          ? data.furthestPositionMs.value
          : this.furthestPositionMs,
      watchedMs: data.watchedMs.present ? data.watchedMs.value : this.watchedMs,
      completed: data.completed.present ? data.completed.value : this.completed,
      clientTs: data.clientTs.present ? data.clientTs.value : this.clientTs,
      rev: data.rev.present ? data.rev.value : this.rev,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LessonTallyRow(')
          ..write('studentId: $studentId, ')
          ..write('contentItemId: $contentItemId, ')
          ..write('furthestPositionMs: $furthestPositionMs, ')
          ..write('watchedMs: $watchedMs, ')
          ..write('completed: $completed, ')
          ..write('clientTs: $clientTs, ')
          ..write('rev: $rev')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    studentId,
    contentItemId,
    furthestPositionMs,
    watchedMs,
    completed,
    clientTs,
    rev,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LessonTallyRow &&
          other.studentId == this.studentId &&
          other.contentItemId == this.contentItemId &&
          other.furthestPositionMs == this.furthestPositionMs &&
          other.watchedMs == this.watchedMs &&
          other.completed == this.completed &&
          other.clientTs == this.clientTs &&
          other.rev == this.rev);
}

class LessonTalliesCompanion extends UpdateCompanion<LessonTallyRow> {
  final Value<String> studentId;
  final Value<String> contentItemId;
  final Value<int> furthestPositionMs;
  final Value<int> watchedMs;
  final Value<bool> completed;
  final Value<String> clientTs;
  final Value<int> rev;
  final Value<int> rowid;
  const LessonTalliesCompanion({
    this.studentId = const Value.absent(),
    this.contentItemId = const Value.absent(),
    this.furthestPositionMs = const Value.absent(),
    this.watchedMs = const Value.absent(),
    this.completed = const Value.absent(),
    this.clientTs = const Value.absent(),
    this.rev = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  LessonTalliesCompanion.insert({
    required String studentId,
    required String contentItemId,
    required int furthestPositionMs,
    required int watchedMs,
    required bool completed,
    required String clientTs,
    required int rev,
    this.rowid = const Value.absent(),
  }) : studentId = Value(studentId),
       contentItemId = Value(contentItemId),
       furthestPositionMs = Value(furthestPositionMs),
       watchedMs = Value(watchedMs),
       completed = Value(completed),
       clientTs = Value(clientTs),
       rev = Value(rev);
  static Insertable<LessonTallyRow> custom({
    Expression<String>? studentId,
    Expression<String>? contentItemId,
    Expression<int>? furthestPositionMs,
    Expression<int>? watchedMs,
    Expression<bool>? completed,
    Expression<String>? clientTs,
    Expression<int>? rev,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (studentId != null) 'student_id': studentId,
      if (contentItemId != null) 'content_item_id': contentItemId,
      if (furthestPositionMs != null)
        'furthest_position_ms': furthestPositionMs,
      if (watchedMs != null) 'watched_ms': watchedMs,
      if (completed != null) 'completed': completed,
      if (clientTs != null) 'client_ts': clientTs,
      if (rev != null) 'rev': rev,
      if (rowid != null) 'rowid': rowid,
    });
  }

  LessonTalliesCompanion copyWith({
    Value<String>? studentId,
    Value<String>? contentItemId,
    Value<int>? furthestPositionMs,
    Value<int>? watchedMs,
    Value<bool>? completed,
    Value<String>? clientTs,
    Value<int>? rev,
    Value<int>? rowid,
  }) {
    return LessonTalliesCompanion(
      studentId: studentId ?? this.studentId,
      contentItemId: contentItemId ?? this.contentItemId,
      furthestPositionMs: furthestPositionMs ?? this.furthestPositionMs,
      watchedMs: watchedMs ?? this.watchedMs,
      completed: completed ?? this.completed,
      clientTs: clientTs ?? this.clientTs,
      rev: rev ?? this.rev,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (studentId.present) {
      map['student_id'] = Variable<String>(studentId.value);
    }
    if (contentItemId.present) {
      map['content_item_id'] = Variable<String>(contentItemId.value);
    }
    if (furthestPositionMs.present) {
      map['furthest_position_ms'] = Variable<int>(furthestPositionMs.value);
    }
    if (watchedMs.present) {
      map['watched_ms'] = Variable<int>(watchedMs.value);
    }
    if (completed.present) {
      map['completed'] = Variable<bool>(completed.value);
    }
    if (clientTs.present) {
      map['client_ts'] = Variable<String>(clientTs.value);
    }
    if (rev.present) {
      map['rev'] = Variable<int>(rev.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('LessonTalliesCompanion(')
          ..write('studentId: $studentId, ')
          ..write('contentItemId: $contentItemId, ')
          ..write('furthestPositionMs: $furthestPositionMs, ')
          ..write('watchedMs: $watchedMs, ')
          ..write('completed: $completed, ')
          ..write('clientTs: $clientTs, ')
          ..write('rev: $rev, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $RegisterDraftsTable extends RegisterDrafts
    with TableInfo<$RegisterDraftsTable, RegisterDraftRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $RegisterDraftsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _sectionIdMeta = const VerificationMeta(
    'sectionId',
  );
  @override
  late final GeneratedColumn<String> sectionId = GeneratedColumn<String>(
    'section_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _dateMeta = const VerificationMeta('date');
  @override
  late final GeneratedColumn<String> date = GeneratedColumn<String>(
    'date',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _periodIdMeta = const VerificationMeta(
    'periodId',
  );
  @override
  late final GeneratedColumn<String> periodId = GeneratedColumn<String>(
    'period_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
    defaultValue: const Constant(''),
  );
  static const VerificationMeta _studentIdMeta = const VerificationMeta(
    'studentId',
  );
  @override
  late final GeneratedColumn<String> studentId = GeneratedColumn<String>(
    'student_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _stateMeta = const VerificationMeta('state');
  @override
  late final GeneratedColumn<String> state = GeneratedColumn<String>(
    'state',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _noteMeta = const VerificationMeta('note');
  @override
  late final GeneratedColumn<String> note = GeneratedColumn<String>(
    'note',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _clearNoteMeta = const VerificationMeta(
    'clearNote',
  );
  @override
  late final GeneratedColumn<bool> clearNote = GeneratedColumn<bool>(
    'clear_note',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("clear_note" IN (0, 1))',
    ),
    defaultValue: const Constant(false),
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<DateTime> updatedAt = GeneratedColumn<DateTime>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    sectionId,
    date,
    periodId,
    studentId,
    state,
    note,
    clearNote,
    updatedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'register_drafts';
  @override
  VerificationContext validateIntegrity(
    Insertable<RegisterDraftRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('section_id')) {
      context.handle(
        _sectionIdMeta,
        sectionId.isAcceptableOrUnknown(data['section_id']!, _sectionIdMeta),
      );
    } else if (isInserting) {
      context.missing(_sectionIdMeta);
    }
    if (data.containsKey('date')) {
      context.handle(
        _dateMeta,
        date.isAcceptableOrUnknown(data['date']!, _dateMeta),
      );
    } else if (isInserting) {
      context.missing(_dateMeta);
    }
    if (data.containsKey('period_id')) {
      context.handle(
        _periodIdMeta,
        periodId.isAcceptableOrUnknown(data['period_id']!, _periodIdMeta),
      );
    }
    if (data.containsKey('student_id')) {
      context.handle(
        _studentIdMeta,
        studentId.isAcceptableOrUnknown(data['student_id']!, _studentIdMeta),
      );
    } else if (isInserting) {
      context.missing(_studentIdMeta);
    }
    if (data.containsKey('state')) {
      context.handle(
        _stateMeta,
        state.isAcceptableOrUnknown(data['state']!, _stateMeta),
      );
    }
    if (data.containsKey('note')) {
      context.handle(
        _noteMeta,
        note.isAcceptableOrUnknown(data['note']!, _noteMeta),
      );
    }
    if (data.containsKey('clear_note')) {
      context.handle(
        _clearNoteMeta,
        clearNote.isAcceptableOrUnknown(data['clear_note']!, _clearNoteMeta),
      );
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {
    sectionId,
    date,
    periodId,
    studentId,
  };
  @override
  RegisterDraftRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return RegisterDraftRow(
      sectionId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}section_id'],
      )!,
      date: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}date'],
      )!,
      periodId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}period_id'],
      )!,
      studentId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}student_id'],
      )!,
      state: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}state'],
      ),
      note: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}note'],
      ),
      clearNote: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}clear_note'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}updated_at'],
      )!,
    );
  }

  @override
  $RegisterDraftsTable createAlias(String alias) {
    return $RegisterDraftsTable(attachedDatabase, alias);
  }
}

class RegisterDraftRow extends DataClass
    implements Insertable<RegisterDraftRow> {
  final String sectionId;

  /// `yyyy-mm-dd`.
  final String date;

  /// The period, or '' for the day itself (a key column cannot be null).
  final String periodId;
  final String studentId;

  /// present, absent or late; null when only the remark was touched.
  final String? state;

  /// The remark typed; null when it was not touched.
  final String? note;

  /// The teacher asked for the remark on file to be removed.
  final bool clearNote;
  final DateTime updatedAt;
  const RegisterDraftRow({
    required this.sectionId,
    required this.date,
    required this.periodId,
    required this.studentId,
    this.state,
    this.note,
    required this.clearNote,
    required this.updatedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['section_id'] = Variable<String>(sectionId);
    map['date'] = Variable<String>(date);
    map['period_id'] = Variable<String>(periodId);
    map['student_id'] = Variable<String>(studentId);
    if (!nullToAbsent || state != null) {
      map['state'] = Variable<String>(state);
    }
    if (!nullToAbsent || note != null) {
      map['note'] = Variable<String>(note);
    }
    map['clear_note'] = Variable<bool>(clearNote);
    map['updated_at'] = Variable<DateTime>(updatedAt);
    return map;
  }

  RegisterDraftsCompanion toCompanion(bool nullToAbsent) {
    return RegisterDraftsCompanion(
      sectionId: Value(sectionId),
      date: Value(date),
      periodId: Value(periodId),
      studentId: Value(studentId),
      state: state == null && nullToAbsent
          ? const Value.absent()
          : Value(state),
      note: note == null && nullToAbsent ? const Value.absent() : Value(note),
      clearNote: Value(clearNote),
      updatedAt: Value(updatedAt),
    );
  }

  factory RegisterDraftRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return RegisterDraftRow(
      sectionId: serializer.fromJson<String>(json['sectionId']),
      date: serializer.fromJson<String>(json['date']),
      periodId: serializer.fromJson<String>(json['periodId']),
      studentId: serializer.fromJson<String>(json['studentId']),
      state: serializer.fromJson<String?>(json['state']),
      note: serializer.fromJson<String?>(json['note']),
      clearNote: serializer.fromJson<bool>(json['clearNote']),
      updatedAt: serializer.fromJson<DateTime>(json['updatedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'sectionId': serializer.toJson<String>(sectionId),
      'date': serializer.toJson<String>(date),
      'periodId': serializer.toJson<String>(periodId),
      'studentId': serializer.toJson<String>(studentId),
      'state': serializer.toJson<String?>(state),
      'note': serializer.toJson<String?>(note),
      'clearNote': serializer.toJson<bool>(clearNote),
      'updatedAt': serializer.toJson<DateTime>(updatedAt),
    };
  }

  RegisterDraftRow copyWith({
    String? sectionId,
    String? date,
    String? periodId,
    String? studentId,
    Value<String?> state = const Value.absent(),
    Value<String?> note = const Value.absent(),
    bool? clearNote,
    DateTime? updatedAt,
  }) => RegisterDraftRow(
    sectionId: sectionId ?? this.sectionId,
    date: date ?? this.date,
    periodId: periodId ?? this.periodId,
    studentId: studentId ?? this.studentId,
    state: state.present ? state.value : this.state,
    note: note.present ? note.value : this.note,
    clearNote: clearNote ?? this.clearNote,
    updatedAt: updatedAt ?? this.updatedAt,
  );
  RegisterDraftRow copyWithCompanion(RegisterDraftsCompanion data) {
    return RegisterDraftRow(
      sectionId: data.sectionId.present ? data.sectionId.value : this.sectionId,
      date: data.date.present ? data.date.value : this.date,
      periodId: data.periodId.present ? data.periodId.value : this.periodId,
      studentId: data.studentId.present ? data.studentId.value : this.studentId,
      state: data.state.present ? data.state.value : this.state,
      note: data.note.present ? data.note.value : this.note,
      clearNote: data.clearNote.present ? data.clearNote.value : this.clearNote,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('RegisterDraftRow(')
          ..write('sectionId: $sectionId, ')
          ..write('date: $date, ')
          ..write('periodId: $periodId, ')
          ..write('studentId: $studentId, ')
          ..write('state: $state, ')
          ..write('note: $note, ')
          ..write('clearNote: $clearNote, ')
          ..write('updatedAt: $updatedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    sectionId,
    date,
    periodId,
    studentId,
    state,
    note,
    clearNote,
    updatedAt,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is RegisterDraftRow &&
          other.sectionId == this.sectionId &&
          other.date == this.date &&
          other.periodId == this.periodId &&
          other.studentId == this.studentId &&
          other.state == this.state &&
          other.note == this.note &&
          other.clearNote == this.clearNote &&
          other.updatedAt == this.updatedAt);
}

class RegisterDraftsCompanion extends UpdateCompanion<RegisterDraftRow> {
  final Value<String> sectionId;
  final Value<String> date;
  final Value<String> periodId;
  final Value<String> studentId;
  final Value<String?> state;
  final Value<String?> note;
  final Value<bool> clearNote;
  final Value<DateTime> updatedAt;
  final Value<int> rowid;
  const RegisterDraftsCompanion({
    this.sectionId = const Value.absent(),
    this.date = const Value.absent(),
    this.periodId = const Value.absent(),
    this.studentId = const Value.absent(),
    this.state = const Value.absent(),
    this.note = const Value.absent(),
    this.clearNote = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  RegisterDraftsCompanion.insert({
    required String sectionId,
    required String date,
    this.periodId = const Value.absent(),
    required String studentId,
    this.state = const Value.absent(),
    this.note = const Value.absent(),
    this.clearNote = const Value.absent(),
    required DateTime updatedAt,
    this.rowid = const Value.absent(),
  }) : sectionId = Value(sectionId),
       date = Value(date),
       studentId = Value(studentId),
       updatedAt = Value(updatedAt);
  static Insertable<RegisterDraftRow> custom({
    Expression<String>? sectionId,
    Expression<String>? date,
    Expression<String>? periodId,
    Expression<String>? studentId,
    Expression<String>? state,
    Expression<String>? note,
    Expression<bool>? clearNote,
    Expression<DateTime>? updatedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (sectionId != null) 'section_id': sectionId,
      if (date != null) 'date': date,
      if (periodId != null) 'period_id': periodId,
      if (studentId != null) 'student_id': studentId,
      if (state != null) 'state': state,
      if (note != null) 'note': note,
      if (clearNote != null) 'clear_note': clearNote,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  RegisterDraftsCompanion copyWith({
    Value<String>? sectionId,
    Value<String>? date,
    Value<String>? periodId,
    Value<String>? studentId,
    Value<String?>? state,
    Value<String?>? note,
    Value<bool>? clearNote,
    Value<DateTime>? updatedAt,
    Value<int>? rowid,
  }) {
    return RegisterDraftsCompanion(
      sectionId: sectionId ?? this.sectionId,
      date: date ?? this.date,
      periodId: periodId ?? this.periodId,
      studentId: studentId ?? this.studentId,
      state: state ?? this.state,
      note: note ?? this.note,
      clearNote: clearNote ?? this.clearNote,
      updatedAt: updatedAt ?? this.updatedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (sectionId.present) {
      map['section_id'] = Variable<String>(sectionId.value);
    }
    if (date.present) {
      map['date'] = Variable<String>(date.value);
    }
    if (periodId.present) {
      map['period_id'] = Variable<String>(periodId.value);
    }
    if (studentId.present) {
      map['student_id'] = Variable<String>(studentId.value);
    }
    if (state.present) {
      map['state'] = Variable<String>(state.value);
    }
    if (note.present) {
      map['note'] = Variable<String>(note.value);
    }
    if (clearNote.present) {
      map['clear_note'] = Variable<bool>(clearNote.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<DateTime>(updatedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('RegisterDraftsCompanion(')
          ..write('sectionId: $sectionId, ')
          ..write('date: $date, ')
          ..write('periodId: $periodId, ')
          ..write('studentId: $studentId, ')
          ..write('state: $state, ')
          ..write('note: $note, ')
          ..write('clearNote: $clearNote, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $ReadCachesTable extends ReadCaches
    with TableInfo<$ReadCachesTable, ReadCacheRow> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $ReadCachesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _keyMeta = const VerificationMeta('key');
  @override
  late final GeneratedColumn<String> key = GeneratedColumn<String>(
    'key',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jsonMeta = const VerificationMeta('json');
  @override
  late final GeneratedColumn<String> json = GeneratedColumn<String>(
    'json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _savedAtMeta = const VerificationMeta(
    'savedAt',
  );
  @override
  late final GeneratedColumn<DateTime> savedAt = GeneratedColumn<DateTime>(
    'saved_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [key, json, savedAt];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'read_cache';
  @override
  VerificationContext validateIntegrity(
    Insertable<ReadCacheRow> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('key')) {
      context.handle(
        _keyMeta,
        key.isAcceptableOrUnknown(data['key']!, _keyMeta),
      );
    } else if (isInserting) {
      context.missing(_keyMeta);
    }
    if (data.containsKey('json')) {
      context.handle(
        _jsonMeta,
        json.isAcceptableOrUnknown(data['json']!, _jsonMeta),
      );
    } else if (isInserting) {
      context.missing(_jsonMeta);
    }
    if (data.containsKey('saved_at')) {
      context.handle(
        _savedAtMeta,
        savedAt.isAcceptableOrUnknown(data['saved_at']!, _savedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_savedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {key};
  @override
  ReadCacheRow map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return ReadCacheRow(
      key: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}key'],
      )!,
      json: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}json'],
      )!,
      savedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}saved_at'],
      )!,
    );
  }

  @override
  $ReadCachesTable createAlias(String alias) {
    return $ReadCachesTable(attachedDatabase, alias);
  }
}

class ReadCacheRow extends DataClass implements Insertable<ReadCacheRow> {
  final String key;

  /// JSON, whatever shape the one reader of this key wrote.
  final String json;
  final DateTime savedAt;
  const ReadCacheRow({
    required this.key,
    required this.json,
    required this.savedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['key'] = Variable<String>(key);
    map['json'] = Variable<String>(json);
    map['saved_at'] = Variable<DateTime>(savedAt);
    return map;
  }

  ReadCachesCompanion toCompanion(bool nullToAbsent) {
    return ReadCachesCompanion(
      key: Value(key),
      json: Value(json),
      savedAt: Value(savedAt),
    );
  }

  factory ReadCacheRow.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return ReadCacheRow(
      key: serializer.fromJson<String>(json['key']),
      json: serializer.fromJson<String>(json['json']),
      savedAt: serializer.fromJson<DateTime>(json['savedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'key': serializer.toJson<String>(key),
      'json': serializer.toJson<String>(json),
      'savedAt': serializer.toJson<DateTime>(savedAt),
    };
  }

  ReadCacheRow copyWith({String? key, String? json, DateTime? savedAt}) =>
      ReadCacheRow(
        key: key ?? this.key,
        json: json ?? this.json,
        savedAt: savedAt ?? this.savedAt,
      );
  ReadCacheRow copyWithCompanion(ReadCachesCompanion data) {
    return ReadCacheRow(
      key: data.key.present ? data.key.value : this.key,
      json: data.json.present ? data.json.value : this.json,
      savedAt: data.savedAt.present ? data.savedAt.value : this.savedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('ReadCacheRow(')
          ..write('key: $key, ')
          ..write('json: $json, ')
          ..write('savedAt: $savedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(key, json, savedAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is ReadCacheRow &&
          other.key == this.key &&
          other.json == this.json &&
          other.savedAt == this.savedAt);
}

class ReadCachesCompanion extends UpdateCompanion<ReadCacheRow> {
  final Value<String> key;
  final Value<String> json;
  final Value<DateTime> savedAt;
  final Value<int> rowid;
  const ReadCachesCompanion({
    this.key = const Value.absent(),
    this.json = const Value.absent(),
    this.savedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  ReadCachesCompanion.insert({
    required String key,
    required String json,
    required DateTime savedAt,
    this.rowid = const Value.absent(),
  }) : key = Value(key),
       json = Value(json),
       savedAt = Value(savedAt);
  static Insertable<ReadCacheRow> custom({
    Expression<String>? key,
    Expression<String>? json,
    Expression<DateTime>? savedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (key != null) 'key': key,
      if (json != null) 'json': json,
      if (savedAt != null) 'saved_at': savedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  ReadCachesCompanion copyWith({
    Value<String>? key,
    Value<String>? json,
    Value<DateTime>? savedAt,
    Value<int>? rowid,
  }) {
    return ReadCachesCompanion(
      key: key ?? this.key,
      json: json ?? this.json,
      savedAt: savedAt ?? this.savedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (key.present) {
      map['key'] = Variable<String>(key.value);
    }
    if (json.present) {
      map['json'] = Variable<String>(json.value);
    }
    if (savedAt.present) {
      map['saved_at'] = Variable<DateTime>(savedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('ReadCachesCompanion(')
          ..write('key: $key, ')
          ..write('json: $json, ')
          ..write('savedAt: $savedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

abstract class _$LocalDatabase extends GeneratedDatabase {
  _$LocalDatabase(QueryExecutor e) : super(e);
  $LocalDatabaseManager get managers => $LocalDatabaseManager(this);
  late final $StudentsTable students = $StudentsTable(this);
  late final $SectionsTable sections = $SectionsTable(this);
  late final $SchoolClassesTable schoolClasses = $SchoolClassesTable(this);
  late final $AttendanceMarksTable attendanceMarks = $AttendanceMarksTable(
    this,
  );
  late final $TimetableEntriesTable timetableEntries = $TimetableEntriesTable(
    this,
  );
  late final $ExamResultsTable examResults = $ExamResultsTable(this);
  late final $ChatChannelsTable chatChannels = $ChatChannelsTable(this);
  late final $ChatMessagesTable chatMessages = $ChatMessagesTable(this);
  late final $ContentItemsTable contentItems = $ContentItemsTable(this);
  late final $ContentProgressRowsTable contentProgressRows =
      $ContentProgressRowsTable(this);
  late final $SyncStatesTable syncStates = $SyncStatesTable(this);
  late final $OutboxEntriesTable outboxEntries = $OutboxEntriesTable(this);
  late final $LessonTalliesTable lessonTallies = $LessonTalliesTable(this);
  late final $RegisterDraftsTable registerDrafts = $RegisterDraftsTable(this);
  late final $ReadCachesTable readCaches = $ReadCachesTable(this);
  late final Index attendanceMarksByStudent = Index(
    'attendance_marks_by_student',
    'CREATE INDEX attendance_marks_by_student ON attendance_marks (student_id, attendance_date)',
  );
  late final Index examResultsByStudent = Index(
    'exam_results_by_student',
    'CREATE INDEX exam_results_by_student ON exam_results (student_id)',
  );
  late final Index chatMessagesByChannel = Index(
    'chat_messages_by_channel',
    'CREATE INDEX chat_messages_by_channel ON chat_messages (channel_id, received_at)',
  );
  late final Index contentProgressByStudent = Index(
    'content_progress_by_student',
    'CREATE INDEX content_progress_by_student ON content_progress (student_id)',
  );
  late final Index outboxByEntity = Index(
    'outbox_by_entity',
    'CREATE INDEX outbox_by_entity ON outbox (entity, id)',
  );
  @override
  Iterable<TableInfo<Table, Object?>> get allTables =>
      allSchemaEntities.whereType<TableInfo<Table, Object?>>();
  @override
  List<DatabaseSchemaEntity> get allSchemaEntities => [
    students,
    sections,
    schoolClasses,
    attendanceMarks,
    timetableEntries,
    examResults,
    chatChannels,
    chatMessages,
    contentItems,
    contentProgressRows,
    syncStates,
    outboxEntries,
    lessonTallies,
    registerDrafts,
    readCaches,
    attendanceMarksByStudent,
    examResultsByStudent,
    chatMessagesByChannel,
    contentProgressByStudent,
    outboxByEntity,
  ];
}

typedef $$StudentsTableCreateCompanionBuilder =
    StudentsCompanion Function({
      required String id,
      required String branchId,
      Value<String?> sectionId,
      required String admissionNo,
      required String fullName,
      Value<String?> dateOfBirth,
      Value<String?> gender,
      required String status,
      Value<String?> photoUpdatedAt,
      Value<String?> medicalNotes,
      Value<String?> counsellorNotes,
      required String updatedAt,
      required int syncEpoch,
      Value<int> rowid,
    });
typedef $$StudentsTableUpdateCompanionBuilder =
    StudentsCompanion Function({
      Value<String> id,
      Value<String> branchId,
      Value<String?> sectionId,
      Value<String> admissionNo,
      Value<String> fullName,
      Value<String?> dateOfBirth,
      Value<String?> gender,
      Value<String> status,
      Value<String?> photoUpdatedAt,
      Value<String?> medicalNotes,
      Value<String?> counsellorNotes,
      Value<String> updatedAt,
      Value<int> syncEpoch,
      Value<int> rowid,
    });

class $$StudentsTableFilterComposer
    extends Composer<_$LocalDatabase, $StudentsTable> {
  $$StudentsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get branchId => $composableBuilder(
    column: $table.branchId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get sectionId => $composableBuilder(
    column: $table.sectionId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get admissionNo => $composableBuilder(
    column: $table.admissionNo,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get fullName => $composableBuilder(
    column: $table.fullName,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get dateOfBirth => $composableBuilder(
    column: $table.dateOfBirth,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get gender => $composableBuilder(
    column: $table.gender,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get status => $composableBuilder(
    column: $table.status,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get photoUpdatedAt => $composableBuilder(
    column: $table.photoUpdatedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get medicalNotes => $composableBuilder(
    column: $table.medicalNotes,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get counsellorNotes => $composableBuilder(
    column: $table.counsellorNotes,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnFilters(column),
  );
}

class $$StudentsTableOrderingComposer
    extends Composer<_$LocalDatabase, $StudentsTable> {
  $$StudentsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get branchId => $composableBuilder(
    column: $table.branchId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get sectionId => $composableBuilder(
    column: $table.sectionId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get admissionNo => $composableBuilder(
    column: $table.admissionNo,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get fullName => $composableBuilder(
    column: $table.fullName,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get dateOfBirth => $composableBuilder(
    column: $table.dateOfBirth,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get gender => $composableBuilder(
    column: $table.gender,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get status => $composableBuilder(
    column: $table.status,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get photoUpdatedAt => $composableBuilder(
    column: $table.photoUpdatedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get medicalNotes => $composableBuilder(
    column: $table.medicalNotes,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get counsellorNotes => $composableBuilder(
    column: $table.counsellorNotes,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$StudentsTableAnnotationComposer
    extends Composer<_$LocalDatabase, $StudentsTable> {
  $$StudentsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get branchId =>
      $composableBuilder(column: $table.branchId, builder: (column) => column);

  GeneratedColumn<String> get sectionId =>
      $composableBuilder(column: $table.sectionId, builder: (column) => column);

  GeneratedColumn<String> get admissionNo => $composableBuilder(
    column: $table.admissionNo,
    builder: (column) => column,
  );

  GeneratedColumn<String> get fullName =>
      $composableBuilder(column: $table.fullName, builder: (column) => column);

  GeneratedColumn<String> get dateOfBirth => $composableBuilder(
    column: $table.dateOfBirth,
    builder: (column) => column,
  );

  GeneratedColumn<String> get gender =>
      $composableBuilder(column: $table.gender, builder: (column) => column);

  GeneratedColumn<String> get status =>
      $composableBuilder(column: $table.status, builder: (column) => column);

  GeneratedColumn<String> get photoUpdatedAt => $composableBuilder(
    column: $table.photoUpdatedAt,
    builder: (column) => column,
  );

  GeneratedColumn<String> get medicalNotes => $composableBuilder(
    column: $table.medicalNotes,
    builder: (column) => column,
  );

  GeneratedColumn<String> get counsellorNotes => $composableBuilder(
    column: $table.counsellorNotes,
    builder: (column) => column,
  );

  GeneratedColumn<String> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);

  GeneratedColumn<int> get syncEpoch =>
      $composableBuilder(column: $table.syncEpoch, builder: (column) => column);
}

class $$StudentsTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $StudentsTable,
          LocalStudent,
          $$StudentsTableFilterComposer,
          $$StudentsTableOrderingComposer,
          $$StudentsTableAnnotationComposer,
          $$StudentsTableCreateCompanionBuilder,
          $$StudentsTableUpdateCompanionBuilder,
          (
            LocalStudent,
            BaseReferences<_$LocalDatabase, $StudentsTable, LocalStudent>,
          ),
          LocalStudent,
          PrefetchHooks Function()
        > {
  $$StudentsTableTableManager(_$LocalDatabase db, $StudentsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$StudentsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$StudentsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$StudentsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> branchId = const Value.absent(),
                Value<String?> sectionId = const Value.absent(),
                Value<String> admissionNo = const Value.absent(),
                Value<String> fullName = const Value.absent(),
                Value<String?> dateOfBirth = const Value.absent(),
                Value<String?> gender = const Value.absent(),
                Value<String> status = const Value.absent(),
                Value<String?> photoUpdatedAt = const Value.absent(),
                Value<String?> medicalNotes = const Value.absent(),
                Value<String?> counsellorNotes = const Value.absent(),
                Value<String> updatedAt = const Value.absent(),
                Value<int> syncEpoch = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => StudentsCompanion(
                id: id,
                branchId: branchId,
                sectionId: sectionId,
                admissionNo: admissionNo,
                fullName: fullName,
                dateOfBirth: dateOfBirth,
                gender: gender,
                status: status,
                photoUpdatedAt: photoUpdatedAt,
                medicalNotes: medicalNotes,
                counsellorNotes: counsellorNotes,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String branchId,
                Value<String?> sectionId = const Value.absent(),
                required String admissionNo,
                required String fullName,
                Value<String?> dateOfBirth = const Value.absent(),
                Value<String?> gender = const Value.absent(),
                required String status,
                Value<String?> photoUpdatedAt = const Value.absent(),
                Value<String?> medicalNotes = const Value.absent(),
                Value<String?> counsellorNotes = const Value.absent(),
                required String updatedAt,
                required int syncEpoch,
                Value<int> rowid = const Value.absent(),
              }) => StudentsCompanion.insert(
                id: id,
                branchId: branchId,
                sectionId: sectionId,
                admissionNo: admissionNo,
                fullName: fullName,
                dateOfBirth: dateOfBirth,
                gender: gender,
                status: status,
                photoUpdatedAt: photoUpdatedAt,
                medicalNotes: medicalNotes,
                counsellorNotes: counsellorNotes,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$StudentsTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $StudentsTable,
      LocalStudent,
      $$StudentsTableFilterComposer,
      $$StudentsTableOrderingComposer,
      $$StudentsTableAnnotationComposer,
      $$StudentsTableCreateCompanionBuilder,
      $$StudentsTableUpdateCompanionBuilder,
      (
        LocalStudent,
        BaseReferences<_$LocalDatabase, $StudentsTable, LocalStudent>,
      ),
      LocalStudent,
      PrefetchHooks Function()
    >;
typedef $$SectionsTableCreateCompanionBuilder =
    SectionsCompanion Function({
      required String id,
      required String classId,
      required String name,
      Value<String?> room,
      Value<int?> capacity,
      Value<String?> classTeacherId,
      required bool active,
      required String updatedAt,
      required int syncEpoch,
      Value<int> rowid,
    });
typedef $$SectionsTableUpdateCompanionBuilder =
    SectionsCompanion Function({
      Value<String> id,
      Value<String> classId,
      Value<String> name,
      Value<String?> room,
      Value<int?> capacity,
      Value<String?> classTeacherId,
      Value<bool> active,
      Value<String> updatedAt,
      Value<int> syncEpoch,
      Value<int> rowid,
    });

class $$SectionsTableFilterComposer
    extends Composer<_$LocalDatabase, $SectionsTable> {
  $$SectionsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get classId => $composableBuilder(
    column: $table.classId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get room => $composableBuilder(
    column: $table.room,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get capacity => $composableBuilder(
    column: $table.capacity,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get classTeacherId => $composableBuilder(
    column: $table.classTeacherId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get active => $composableBuilder(
    column: $table.active,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnFilters(column),
  );
}

class $$SectionsTableOrderingComposer
    extends Composer<_$LocalDatabase, $SectionsTable> {
  $$SectionsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get classId => $composableBuilder(
    column: $table.classId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get room => $composableBuilder(
    column: $table.room,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get capacity => $composableBuilder(
    column: $table.capacity,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get classTeacherId => $composableBuilder(
    column: $table.classTeacherId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get active => $composableBuilder(
    column: $table.active,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$SectionsTableAnnotationComposer
    extends Composer<_$LocalDatabase, $SectionsTable> {
  $$SectionsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get classId =>
      $composableBuilder(column: $table.classId, builder: (column) => column);

  GeneratedColumn<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumn<String> get room =>
      $composableBuilder(column: $table.room, builder: (column) => column);

  GeneratedColumn<int> get capacity =>
      $composableBuilder(column: $table.capacity, builder: (column) => column);

  GeneratedColumn<String> get classTeacherId => $composableBuilder(
    column: $table.classTeacherId,
    builder: (column) => column,
  );

  GeneratedColumn<bool> get active =>
      $composableBuilder(column: $table.active, builder: (column) => column);

  GeneratedColumn<String> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);

  GeneratedColumn<int> get syncEpoch =>
      $composableBuilder(column: $table.syncEpoch, builder: (column) => column);
}

class $$SectionsTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $SectionsTable,
          LocalSection,
          $$SectionsTableFilterComposer,
          $$SectionsTableOrderingComposer,
          $$SectionsTableAnnotationComposer,
          $$SectionsTableCreateCompanionBuilder,
          $$SectionsTableUpdateCompanionBuilder,
          (
            LocalSection,
            BaseReferences<_$LocalDatabase, $SectionsTable, LocalSection>,
          ),
          LocalSection,
          PrefetchHooks Function()
        > {
  $$SectionsTableTableManager(_$LocalDatabase db, $SectionsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$SectionsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$SectionsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$SectionsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> classId = const Value.absent(),
                Value<String> name = const Value.absent(),
                Value<String?> room = const Value.absent(),
                Value<int?> capacity = const Value.absent(),
                Value<String?> classTeacherId = const Value.absent(),
                Value<bool> active = const Value.absent(),
                Value<String> updatedAt = const Value.absent(),
                Value<int> syncEpoch = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => SectionsCompanion(
                id: id,
                classId: classId,
                name: name,
                room: room,
                capacity: capacity,
                classTeacherId: classTeacherId,
                active: active,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String classId,
                required String name,
                Value<String?> room = const Value.absent(),
                Value<int?> capacity = const Value.absent(),
                Value<String?> classTeacherId = const Value.absent(),
                required bool active,
                required String updatedAt,
                required int syncEpoch,
                Value<int> rowid = const Value.absent(),
              }) => SectionsCompanion.insert(
                id: id,
                classId: classId,
                name: name,
                room: room,
                capacity: capacity,
                classTeacherId: classTeacherId,
                active: active,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$SectionsTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $SectionsTable,
      LocalSection,
      $$SectionsTableFilterComposer,
      $$SectionsTableOrderingComposer,
      $$SectionsTableAnnotationComposer,
      $$SectionsTableCreateCompanionBuilder,
      $$SectionsTableUpdateCompanionBuilder,
      (
        LocalSection,
        BaseReferences<_$LocalDatabase, $SectionsTable, LocalSection>,
      ),
      LocalSection,
      PrefetchHooks Function()
    >;
typedef $$SchoolClassesTableCreateCompanionBuilder =
    SchoolClassesCompanion Function({
      required String id,
      required String branchId,
      required String academicYear,
      required String name,
      required int ordinal,
      required bool active,
      required String updatedAt,
      required int syncEpoch,
      Value<int> rowid,
    });
typedef $$SchoolClassesTableUpdateCompanionBuilder =
    SchoolClassesCompanion Function({
      Value<String> id,
      Value<String> branchId,
      Value<String> academicYear,
      Value<String> name,
      Value<int> ordinal,
      Value<bool> active,
      Value<String> updatedAt,
      Value<int> syncEpoch,
      Value<int> rowid,
    });

class $$SchoolClassesTableFilterComposer
    extends Composer<_$LocalDatabase, $SchoolClassesTable> {
  $$SchoolClassesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get branchId => $composableBuilder(
    column: $table.branchId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get academicYear => $composableBuilder(
    column: $table.academicYear,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get ordinal => $composableBuilder(
    column: $table.ordinal,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get active => $composableBuilder(
    column: $table.active,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnFilters(column),
  );
}

class $$SchoolClassesTableOrderingComposer
    extends Composer<_$LocalDatabase, $SchoolClassesTable> {
  $$SchoolClassesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get branchId => $composableBuilder(
    column: $table.branchId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get academicYear => $composableBuilder(
    column: $table.academicYear,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get ordinal => $composableBuilder(
    column: $table.ordinal,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get active => $composableBuilder(
    column: $table.active,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$SchoolClassesTableAnnotationComposer
    extends Composer<_$LocalDatabase, $SchoolClassesTable> {
  $$SchoolClassesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get branchId =>
      $composableBuilder(column: $table.branchId, builder: (column) => column);

  GeneratedColumn<String> get academicYear => $composableBuilder(
    column: $table.academicYear,
    builder: (column) => column,
  );

  GeneratedColumn<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumn<int> get ordinal =>
      $composableBuilder(column: $table.ordinal, builder: (column) => column);

  GeneratedColumn<bool> get active =>
      $composableBuilder(column: $table.active, builder: (column) => column);

  GeneratedColumn<String> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);

  GeneratedColumn<int> get syncEpoch =>
      $composableBuilder(column: $table.syncEpoch, builder: (column) => column);
}

class $$SchoolClassesTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $SchoolClassesTable,
          LocalClass,
          $$SchoolClassesTableFilterComposer,
          $$SchoolClassesTableOrderingComposer,
          $$SchoolClassesTableAnnotationComposer,
          $$SchoolClassesTableCreateCompanionBuilder,
          $$SchoolClassesTableUpdateCompanionBuilder,
          (
            LocalClass,
            BaseReferences<_$LocalDatabase, $SchoolClassesTable, LocalClass>,
          ),
          LocalClass,
          PrefetchHooks Function()
        > {
  $$SchoolClassesTableTableManager(
    _$LocalDatabase db,
    $SchoolClassesTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$SchoolClassesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$SchoolClassesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$SchoolClassesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> branchId = const Value.absent(),
                Value<String> academicYear = const Value.absent(),
                Value<String> name = const Value.absent(),
                Value<int> ordinal = const Value.absent(),
                Value<bool> active = const Value.absent(),
                Value<String> updatedAt = const Value.absent(),
                Value<int> syncEpoch = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => SchoolClassesCompanion(
                id: id,
                branchId: branchId,
                academicYear: academicYear,
                name: name,
                ordinal: ordinal,
                active: active,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String branchId,
                required String academicYear,
                required String name,
                required int ordinal,
                required bool active,
                required String updatedAt,
                required int syncEpoch,
                Value<int> rowid = const Value.absent(),
              }) => SchoolClassesCompanion.insert(
                id: id,
                branchId: branchId,
                academicYear: academicYear,
                name: name,
                ordinal: ordinal,
                active: active,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$SchoolClassesTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $SchoolClassesTable,
      LocalClass,
      $$SchoolClassesTableFilterComposer,
      $$SchoolClassesTableOrderingComposer,
      $$SchoolClassesTableAnnotationComposer,
      $$SchoolClassesTableCreateCompanionBuilder,
      $$SchoolClassesTableUpdateCompanionBuilder,
      (
        LocalClass,
        BaseReferences<_$LocalDatabase, $SchoolClassesTable, LocalClass>,
      ),
      LocalClass,
      PrefetchHooks Function()
    >;
typedef $$AttendanceMarksTableCreateCompanionBuilder =
    AttendanceMarksCompanion Function({
      required String id,
      required String studentId,
      required String attendanceDate,
      Value<String?> periodId,
      required String state,
      required String source,
      Value<String?> note,
      required String updatedAt,
      required int syncEpoch,
      Value<int> rowid,
    });
typedef $$AttendanceMarksTableUpdateCompanionBuilder =
    AttendanceMarksCompanion Function({
      Value<String> id,
      Value<String> studentId,
      Value<String> attendanceDate,
      Value<String?> periodId,
      Value<String> state,
      Value<String> source,
      Value<String?> note,
      Value<String> updatedAt,
      Value<int> syncEpoch,
      Value<int> rowid,
    });

class $$AttendanceMarksTableFilterComposer
    extends Composer<_$LocalDatabase, $AttendanceMarksTable> {
  $$AttendanceMarksTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get studentId => $composableBuilder(
    column: $table.studentId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get attendanceDate => $composableBuilder(
    column: $table.attendanceDate,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get periodId => $composableBuilder(
    column: $table.periodId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get state => $composableBuilder(
    column: $table.state,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get source => $composableBuilder(
    column: $table.source,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get note => $composableBuilder(
    column: $table.note,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnFilters(column),
  );
}

class $$AttendanceMarksTableOrderingComposer
    extends Composer<_$LocalDatabase, $AttendanceMarksTable> {
  $$AttendanceMarksTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get studentId => $composableBuilder(
    column: $table.studentId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get attendanceDate => $composableBuilder(
    column: $table.attendanceDate,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get periodId => $composableBuilder(
    column: $table.periodId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get state => $composableBuilder(
    column: $table.state,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get source => $composableBuilder(
    column: $table.source,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get note => $composableBuilder(
    column: $table.note,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$AttendanceMarksTableAnnotationComposer
    extends Composer<_$LocalDatabase, $AttendanceMarksTable> {
  $$AttendanceMarksTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get studentId =>
      $composableBuilder(column: $table.studentId, builder: (column) => column);

  GeneratedColumn<String> get attendanceDate => $composableBuilder(
    column: $table.attendanceDate,
    builder: (column) => column,
  );

  GeneratedColumn<String> get periodId =>
      $composableBuilder(column: $table.periodId, builder: (column) => column);

  GeneratedColumn<String> get state =>
      $composableBuilder(column: $table.state, builder: (column) => column);

  GeneratedColumn<String> get source =>
      $composableBuilder(column: $table.source, builder: (column) => column);

  GeneratedColumn<String> get note =>
      $composableBuilder(column: $table.note, builder: (column) => column);

  GeneratedColumn<String> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);

  GeneratedColumn<int> get syncEpoch =>
      $composableBuilder(column: $table.syncEpoch, builder: (column) => column);
}

class $$AttendanceMarksTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $AttendanceMarksTable,
          LocalAttendanceMark,
          $$AttendanceMarksTableFilterComposer,
          $$AttendanceMarksTableOrderingComposer,
          $$AttendanceMarksTableAnnotationComposer,
          $$AttendanceMarksTableCreateCompanionBuilder,
          $$AttendanceMarksTableUpdateCompanionBuilder,
          (
            LocalAttendanceMark,
            BaseReferences<
              _$LocalDatabase,
              $AttendanceMarksTable,
              LocalAttendanceMark
            >,
          ),
          LocalAttendanceMark,
          PrefetchHooks Function()
        > {
  $$AttendanceMarksTableTableManager(
    _$LocalDatabase db,
    $AttendanceMarksTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$AttendanceMarksTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$AttendanceMarksTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$AttendanceMarksTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> studentId = const Value.absent(),
                Value<String> attendanceDate = const Value.absent(),
                Value<String?> periodId = const Value.absent(),
                Value<String> state = const Value.absent(),
                Value<String> source = const Value.absent(),
                Value<String?> note = const Value.absent(),
                Value<String> updatedAt = const Value.absent(),
                Value<int> syncEpoch = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => AttendanceMarksCompanion(
                id: id,
                studentId: studentId,
                attendanceDate: attendanceDate,
                periodId: periodId,
                state: state,
                source: source,
                note: note,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String studentId,
                required String attendanceDate,
                Value<String?> periodId = const Value.absent(),
                required String state,
                required String source,
                Value<String?> note = const Value.absent(),
                required String updatedAt,
                required int syncEpoch,
                Value<int> rowid = const Value.absent(),
              }) => AttendanceMarksCompanion.insert(
                id: id,
                studentId: studentId,
                attendanceDate: attendanceDate,
                periodId: periodId,
                state: state,
                source: source,
                note: note,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$AttendanceMarksTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $AttendanceMarksTable,
      LocalAttendanceMark,
      $$AttendanceMarksTableFilterComposer,
      $$AttendanceMarksTableOrderingComposer,
      $$AttendanceMarksTableAnnotationComposer,
      $$AttendanceMarksTableCreateCompanionBuilder,
      $$AttendanceMarksTableUpdateCompanionBuilder,
      (
        LocalAttendanceMark,
        BaseReferences<
          _$LocalDatabase,
          $AttendanceMarksTable,
          LocalAttendanceMark
        >,
      ),
      LocalAttendanceMark,
      PrefetchHooks Function()
    >;
typedef $$TimetableEntriesTableCreateCompanionBuilder =
    TimetableEntriesCompanion Function({
      required String id,
      required String branchId,
      required String sectionId,
      required String periodId,
      required int dayOfWeek,
      Value<String?> subjectId,
      Value<String?> teacherStaffId,
      Value<String?> room,
      required String updatedAt,
      required int syncEpoch,
      Value<int> rowid,
    });
typedef $$TimetableEntriesTableUpdateCompanionBuilder =
    TimetableEntriesCompanion Function({
      Value<String> id,
      Value<String> branchId,
      Value<String> sectionId,
      Value<String> periodId,
      Value<int> dayOfWeek,
      Value<String?> subjectId,
      Value<String?> teacherStaffId,
      Value<String?> room,
      Value<String> updatedAt,
      Value<int> syncEpoch,
      Value<int> rowid,
    });

class $$TimetableEntriesTableFilterComposer
    extends Composer<_$LocalDatabase, $TimetableEntriesTable> {
  $$TimetableEntriesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get branchId => $composableBuilder(
    column: $table.branchId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get sectionId => $composableBuilder(
    column: $table.sectionId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get periodId => $composableBuilder(
    column: $table.periodId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get dayOfWeek => $composableBuilder(
    column: $table.dayOfWeek,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get subjectId => $composableBuilder(
    column: $table.subjectId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get teacherStaffId => $composableBuilder(
    column: $table.teacherStaffId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get room => $composableBuilder(
    column: $table.room,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnFilters(column),
  );
}

class $$TimetableEntriesTableOrderingComposer
    extends Composer<_$LocalDatabase, $TimetableEntriesTable> {
  $$TimetableEntriesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get branchId => $composableBuilder(
    column: $table.branchId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get sectionId => $composableBuilder(
    column: $table.sectionId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get periodId => $composableBuilder(
    column: $table.periodId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get dayOfWeek => $composableBuilder(
    column: $table.dayOfWeek,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get subjectId => $composableBuilder(
    column: $table.subjectId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get teacherStaffId => $composableBuilder(
    column: $table.teacherStaffId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get room => $composableBuilder(
    column: $table.room,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$TimetableEntriesTableAnnotationComposer
    extends Composer<_$LocalDatabase, $TimetableEntriesTable> {
  $$TimetableEntriesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get branchId =>
      $composableBuilder(column: $table.branchId, builder: (column) => column);

  GeneratedColumn<String> get sectionId =>
      $composableBuilder(column: $table.sectionId, builder: (column) => column);

  GeneratedColumn<String> get periodId =>
      $composableBuilder(column: $table.periodId, builder: (column) => column);

  GeneratedColumn<int> get dayOfWeek =>
      $composableBuilder(column: $table.dayOfWeek, builder: (column) => column);

  GeneratedColumn<String> get subjectId =>
      $composableBuilder(column: $table.subjectId, builder: (column) => column);

  GeneratedColumn<String> get teacherStaffId => $composableBuilder(
    column: $table.teacherStaffId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get room =>
      $composableBuilder(column: $table.room, builder: (column) => column);

  GeneratedColumn<String> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);

  GeneratedColumn<int> get syncEpoch =>
      $composableBuilder(column: $table.syncEpoch, builder: (column) => column);
}

class $$TimetableEntriesTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $TimetableEntriesTable,
          LocalTimetableEntry,
          $$TimetableEntriesTableFilterComposer,
          $$TimetableEntriesTableOrderingComposer,
          $$TimetableEntriesTableAnnotationComposer,
          $$TimetableEntriesTableCreateCompanionBuilder,
          $$TimetableEntriesTableUpdateCompanionBuilder,
          (
            LocalTimetableEntry,
            BaseReferences<
              _$LocalDatabase,
              $TimetableEntriesTable,
              LocalTimetableEntry
            >,
          ),
          LocalTimetableEntry,
          PrefetchHooks Function()
        > {
  $$TimetableEntriesTableTableManager(
    _$LocalDatabase db,
    $TimetableEntriesTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$TimetableEntriesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$TimetableEntriesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$TimetableEntriesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> branchId = const Value.absent(),
                Value<String> sectionId = const Value.absent(),
                Value<String> periodId = const Value.absent(),
                Value<int> dayOfWeek = const Value.absent(),
                Value<String?> subjectId = const Value.absent(),
                Value<String?> teacherStaffId = const Value.absent(),
                Value<String?> room = const Value.absent(),
                Value<String> updatedAt = const Value.absent(),
                Value<int> syncEpoch = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => TimetableEntriesCompanion(
                id: id,
                branchId: branchId,
                sectionId: sectionId,
                periodId: periodId,
                dayOfWeek: dayOfWeek,
                subjectId: subjectId,
                teacherStaffId: teacherStaffId,
                room: room,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String branchId,
                required String sectionId,
                required String periodId,
                required int dayOfWeek,
                Value<String?> subjectId = const Value.absent(),
                Value<String?> teacherStaffId = const Value.absent(),
                Value<String?> room = const Value.absent(),
                required String updatedAt,
                required int syncEpoch,
                Value<int> rowid = const Value.absent(),
              }) => TimetableEntriesCompanion.insert(
                id: id,
                branchId: branchId,
                sectionId: sectionId,
                periodId: periodId,
                dayOfWeek: dayOfWeek,
                subjectId: subjectId,
                teacherStaffId: teacherStaffId,
                room: room,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$TimetableEntriesTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $TimetableEntriesTable,
      LocalTimetableEntry,
      $$TimetableEntriesTableFilterComposer,
      $$TimetableEntriesTableOrderingComposer,
      $$TimetableEntriesTableAnnotationComposer,
      $$TimetableEntriesTableCreateCompanionBuilder,
      $$TimetableEntriesTableUpdateCompanionBuilder,
      (
        LocalTimetableEntry,
        BaseReferences<
          _$LocalDatabase,
          $TimetableEntriesTable,
          LocalTimetableEntry
        >,
      ),
      LocalTimetableEntry,
      PrefetchHooks Function()
    >;
typedef $$ExamResultsTableCreateCompanionBuilder =
    ExamResultsCompanion Function({
      required String id,
      required String studentId,
      required String examId,
      required String examName,
      required String academicYear,
      required String subjectId,
      required String subjectName,
      Value<double?> marks,
      required bool absent,
      required double totalMarks,
      Value<double?> percentage,
      Value<String?> grade,
      Value<double?> gradePoint,
      Value<bool?> passed,
      Value<String?> remark,
      required String signedOffBy,
      required String publishedAt,
      required int syncEpoch,
      Value<int> rowid,
    });
typedef $$ExamResultsTableUpdateCompanionBuilder =
    ExamResultsCompanion Function({
      Value<String> id,
      Value<String> studentId,
      Value<String> examId,
      Value<String> examName,
      Value<String> academicYear,
      Value<String> subjectId,
      Value<String> subjectName,
      Value<double?> marks,
      Value<bool> absent,
      Value<double> totalMarks,
      Value<double?> percentage,
      Value<String?> grade,
      Value<double?> gradePoint,
      Value<bool?> passed,
      Value<String?> remark,
      Value<String> signedOffBy,
      Value<String> publishedAt,
      Value<int> syncEpoch,
      Value<int> rowid,
    });

class $$ExamResultsTableFilterComposer
    extends Composer<_$LocalDatabase, $ExamResultsTable> {
  $$ExamResultsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get studentId => $composableBuilder(
    column: $table.studentId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get examId => $composableBuilder(
    column: $table.examId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get examName => $composableBuilder(
    column: $table.examName,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get academicYear => $composableBuilder(
    column: $table.academicYear,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get subjectId => $composableBuilder(
    column: $table.subjectId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get subjectName => $composableBuilder(
    column: $table.subjectName,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get marks => $composableBuilder(
    column: $table.marks,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get absent => $composableBuilder(
    column: $table.absent,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get totalMarks => $composableBuilder(
    column: $table.totalMarks,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get percentage => $composableBuilder(
    column: $table.percentage,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get grade => $composableBuilder(
    column: $table.grade,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get gradePoint => $composableBuilder(
    column: $table.gradePoint,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get passed => $composableBuilder(
    column: $table.passed,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get remark => $composableBuilder(
    column: $table.remark,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get signedOffBy => $composableBuilder(
    column: $table.signedOffBy,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get publishedAt => $composableBuilder(
    column: $table.publishedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnFilters(column),
  );
}

class $$ExamResultsTableOrderingComposer
    extends Composer<_$LocalDatabase, $ExamResultsTable> {
  $$ExamResultsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get studentId => $composableBuilder(
    column: $table.studentId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get examId => $composableBuilder(
    column: $table.examId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get examName => $composableBuilder(
    column: $table.examName,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get academicYear => $composableBuilder(
    column: $table.academicYear,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get subjectId => $composableBuilder(
    column: $table.subjectId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get subjectName => $composableBuilder(
    column: $table.subjectName,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get marks => $composableBuilder(
    column: $table.marks,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get absent => $composableBuilder(
    column: $table.absent,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get totalMarks => $composableBuilder(
    column: $table.totalMarks,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get percentage => $composableBuilder(
    column: $table.percentage,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get grade => $composableBuilder(
    column: $table.grade,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get gradePoint => $composableBuilder(
    column: $table.gradePoint,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get passed => $composableBuilder(
    column: $table.passed,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get remark => $composableBuilder(
    column: $table.remark,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get signedOffBy => $composableBuilder(
    column: $table.signedOffBy,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get publishedAt => $composableBuilder(
    column: $table.publishedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$ExamResultsTableAnnotationComposer
    extends Composer<_$LocalDatabase, $ExamResultsTable> {
  $$ExamResultsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get studentId =>
      $composableBuilder(column: $table.studentId, builder: (column) => column);

  GeneratedColumn<String> get examId =>
      $composableBuilder(column: $table.examId, builder: (column) => column);

  GeneratedColumn<String> get examName =>
      $composableBuilder(column: $table.examName, builder: (column) => column);

  GeneratedColumn<String> get academicYear => $composableBuilder(
    column: $table.academicYear,
    builder: (column) => column,
  );

  GeneratedColumn<String> get subjectId =>
      $composableBuilder(column: $table.subjectId, builder: (column) => column);

  GeneratedColumn<String> get subjectName => $composableBuilder(
    column: $table.subjectName,
    builder: (column) => column,
  );

  GeneratedColumn<double> get marks =>
      $composableBuilder(column: $table.marks, builder: (column) => column);

  GeneratedColumn<bool> get absent =>
      $composableBuilder(column: $table.absent, builder: (column) => column);

  GeneratedColumn<double> get totalMarks => $composableBuilder(
    column: $table.totalMarks,
    builder: (column) => column,
  );

  GeneratedColumn<double> get percentage => $composableBuilder(
    column: $table.percentage,
    builder: (column) => column,
  );

  GeneratedColumn<String> get grade =>
      $composableBuilder(column: $table.grade, builder: (column) => column);

  GeneratedColumn<double> get gradePoint => $composableBuilder(
    column: $table.gradePoint,
    builder: (column) => column,
  );

  GeneratedColumn<bool> get passed =>
      $composableBuilder(column: $table.passed, builder: (column) => column);

  GeneratedColumn<String> get remark =>
      $composableBuilder(column: $table.remark, builder: (column) => column);

  GeneratedColumn<String> get signedOffBy => $composableBuilder(
    column: $table.signedOffBy,
    builder: (column) => column,
  );

  GeneratedColumn<String> get publishedAt => $composableBuilder(
    column: $table.publishedAt,
    builder: (column) => column,
  );

  GeneratedColumn<int> get syncEpoch =>
      $composableBuilder(column: $table.syncEpoch, builder: (column) => column);
}

class $$ExamResultsTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $ExamResultsTable,
          LocalExamResult,
          $$ExamResultsTableFilterComposer,
          $$ExamResultsTableOrderingComposer,
          $$ExamResultsTableAnnotationComposer,
          $$ExamResultsTableCreateCompanionBuilder,
          $$ExamResultsTableUpdateCompanionBuilder,
          (
            LocalExamResult,
            BaseReferences<_$LocalDatabase, $ExamResultsTable, LocalExamResult>,
          ),
          LocalExamResult,
          PrefetchHooks Function()
        > {
  $$ExamResultsTableTableManager(_$LocalDatabase db, $ExamResultsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$ExamResultsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$ExamResultsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$ExamResultsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> studentId = const Value.absent(),
                Value<String> examId = const Value.absent(),
                Value<String> examName = const Value.absent(),
                Value<String> academicYear = const Value.absent(),
                Value<String> subjectId = const Value.absent(),
                Value<String> subjectName = const Value.absent(),
                Value<double?> marks = const Value.absent(),
                Value<bool> absent = const Value.absent(),
                Value<double> totalMarks = const Value.absent(),
                Value<double?> percentage = const Value.absent(),
                Value<String?> grade = const Value.absent(),
                Value<double?> gradePoint = const Value.absent(),
                Value<bool?> passed = const Value.absent(),
                Value<String?> remark = const Value.absent(),
                Value<String> signedOffBy = const Value.absent(),
                Value<String> publishedAt = const Value.absent(),
                Value<int> syncEpoch = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ExamResultsCompanion(
                id: id,
                studentId: studentId,
                examId: examId,
                examName: examName,
                academicYear: academicYear,
                subjectId: subjectId,
                subjectName: subjectName,
                marks: marks,
                absent: absent,
                totalMarks: totalMarks,
                percentage: percentage,
                grade: grade,
                gradePoint: gradePoint,
                passed: passed,
                remark: remark,
                signedOffBy: signedOffBy,
                publishedAt: publishedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String studentId,
                required String examId,
                required String examName,
                required String academicYear,
                required String subjectId,
                required String subjectName,
                Value<double?> marks = const Value.absent(),
                required bool absent,
                required double totalMarks,
                Value<double?> percentage = const Value.absent(),
                Value<String?> grade = const Value.absent(),
                Value<double?> gradePoint = const Value.absent(),
                Value<bool?> passed = const Value.absent(),
                Value<String?> remark = const Value.absent(),
                required String signedOffBy,
                required String publishedAt,
                required int syncEpoch,
                Value<int> rowid = const Value.absent(),
              }) => ExamResultsCompanion.insert(
                id: id,
                studentId: studentId,
                examId: examId,
                examName: examName,
                academicYear: academicYear,
                subjectId: subjectId,
                subjectName: subjectName,
                marks: marks,
                absent: absent,
                totalMarks: totalMarks,
                percentage: percentage,
                grade: grade,
                gradePoint: gradePoint,
                passed: passed,
                remark: remark,
                signedOffBy: signedOffBy,
                publishedAt: publishedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$ExamResultsTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $ExamResultsTable,
      LocalExamResult,
      $$ExamResultsTableFilterComposer,
      $$ExamResultsTableOrderingComposer,
      $$ExamResultsTableAnnotationComposer,
      $$ExamResultsTableCreateCompanionBuilder,
      $$ExamResultsTableUpdateCompanionBuilder,
      (
        LocalExamResult,
        BaseReferences<_$LocalDatabase, $ExamResultsTable, LocalExamResult>,
      ),
      LocalExamResult,
      PrefetchHooks Function()
    >;
typedef $$ChatChannelsTableCreateCompanionBuilder =
    ChatChannelsCompanion Function({
      required String id,
      required String branchId,
      required String kind,
      Value<String?> sectionId,
      required String name,
      Value<String?> topic,
      required String status,
      Value<String?> moderatorUserId,
      Value<String?> memberRole,
      required bool left,
      Value<String?> archivedAt,
      required String updatedAt,
      required int syncEpoch,
      Value<int> rowid,
    });
typedef $$ChatChannelsTableUpdateCompanionBuilder =
    ChatChannelsCompanion Function({
      Value<String> id,
      Value<String> branchId,
      Value<String> kind,
      Value<String?> sectionId,
      Value<String> name,
      Value<String?> topic,
      Value<String> status,
      Value<String?> moderatorUserId,
      Value<String?> memberRole,
      Value<bool> left,
      Value<String?> archivedAt,
      Value<String> updatedAt,
      Value<int> syncEpoch,
      Value<int> rowid,
    });

class $$ChatChannelsTableFilterComposer
    extends Composer<_$LocalDatabase, $ChatChannelsTable> {
  $$ChatChannelsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get branchId => $composableBuilder(
    column: $table.branchId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get kind => $composableBuilder(
    column: $table.kind,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get sectionId => $composableBuilder(
    column: $table.sectionId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get topic => $composableBuilder(
    column: $table.topic,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get status => $composableBuilder(
    column: $table.status,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get moderatorUserId => $composableBuilder(
    column: $table.moderatorUserId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get memberRole => $composableBuilder(
    column: $table.memberRole,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get left => $composableBuilder(
    column: $table.left,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get archivedAt => $composableBuilder(
    column: $table.archivedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnFilters(column),
  );
}

class $$ChatChannelsTableOrderingComposer
    extends Composer<_$LocalDatabase, $ChatChannelsTable> {
  $$ChatChannelsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get branchId => $composableBuilder(
    column: $table.branchId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get kind => $composableBuilder(
    column: $table.kind,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get sectionId => $composableBuilder(
    column: $table.sectionId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get name => $composableBuilder(
    column: $table.name,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get topic => $composableBuilder(
    column: $table.topic,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get status => $composableBuilder(
    column: $table.status,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get moderatorUserId => $composableBuilder(
    column: $table.moderatorUserId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get memberRole => $composableBuilder(
    column: $table.memberRole,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get left => $composableBuilder(
    column: $table.left,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get archivedAt => $composableBuilder(
    column: $table.archivedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$ChatChannelsTableAnnotationComposer
    extends Composer<_$LocalDatabase, $ChatChannelsTable> {
  $$ChatChannelsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get branchId =>
      $composableBuilder(column: $table.branchId, builder: (column) => column);

  GeneratedColumn<String> get kind =>
      $composableBuilder(column: $table.kind, builder: (column) => column);

  GeneratedColumn<String> get sectionId =>
      $composableBuilder(column: $table.sectionId, builder: (column) => column);

  GeneratedColumn<String> get name =>
      $composableBuilder(column: $table.name, builder: (column) => column);

  GeneratedColumn<String> get topic =>
      $composableBuilder(column: $table.topic, builder: (column) => column);

  GeneratedColumn<String> get status =>
      $composableBuilder(column: $table.status, builder: (column) => column);

  GeneratedColumn<String> get moderatorUserId => $composableBuilder(
    column: $table.moderatorUserId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get memberRole => $composableBuilder(
    column: $table.memberRole,
    builder: (column) => column,
  );

  GeneratedColumn<bool> get left =>
      $composableBuilder(column: $table.left, builder: (column) => column);

  GeneratedColumn<String> get archivedAt => $composableBuilder(
    column: $table.archivedAt,
    builder: (column) => column,
  );

  GeneratedColumn<String> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);

  GeneratedColumn<int> get syncEpoch =>
      $composableBuilder(column: $table.syncEpoch, builder: (column) => column);
}

class $$ChatChannelsTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $ChatChannelsTable,
          LocalChatChannel,
          $$ChatChannelsTableFilterComposer,
          $$ChatChannelsTableOrderingComposer,
          $$ChatChannelsTableAnnotationComposer,
          $$ChatChannelsTableCreateCompanionBuilder,
          $$ChatChannelsTableUpdateCompanionBuilder,
          (
            LocalChatChannel,
            BaseReferences<
              _$LocalDatabase,
              $ChatChannelsTable,
              LocalChatChannel
            >,
          ),
          LocalChatChannel,
          PrefetchHooks Function()
        > {
  $$ChatChannelsTableTableManager(_$LocalDatabase db, $ChatChannelsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$ChatChannelsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$ChatChannelsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$ChatChannelsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> branchId = const Value.absent(),
                Value<String> kind = const Value.absent(),
                Value<String?> sectionId = const Value.absent(),
                Value<String> name = const Value.absent(),
                Value<String?> topic = const Value.absent(),
                Value<String> status = const Value.absent(),
                Value<String?> moderatorUserId = const Value.absent(),
                Value<String?> memberRole = const Value.absent(),
                Value<bool> left = const Value.absent(),
                Value<String?> archivedAt = const Value.absent(),
                Value<String> updatedAt = const Value.absent(),
                Value<int> syncEpoch = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ChatChannelsCompanion(
                id: id,
                branchId: branchId,
                kind: kind,
                sectionId: sectionId,
                name: name,
                topic: topic,
                status: status,
                moderatorUserId: moderatorUserId,
                memberRole: memberRole,
                left: left,
                archivedAt: archivedAt,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String branchId,
                required String kind,
                Value<String?> sectionId = const Value.absent(),
                required String name,
                Value<String?> topic = const Value.absent(),
                required String status,
                Value<String?> moderatorUserId = const Value.absent(),
                Value<String?> memberRole = const Value.absent(),
                required bool left,
                Value<String?> archivedAt = const Value.absent(),
                required String updatedAt,
                required int syncEpoch,
                Value<int> rowid = const Value.absent(),
              }) => ChatChannelsCompanion.insert(
                id: id,
                branchId: branchId,
                kind: kind,
                sectionId: sectionId,
                name: name,
                topic: topic,
                status: status,
                moderatorUserId: moderatorUserId,
                memberRole: memberRole,
                left: left,
                archivedAt: archivedAt,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$ChatChannelsTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $ChatChannelsTable,
      LocalChatChannel,
      $$ChatChannelsTableFilterComposer,
      $$ChatChannelsTableOrderingComposer,
      $$ChatChannelsTableAnnotationComposer,
      $$ChatChannelsTableCreateCompanionBuilder,
      $$ChatChannelsTableUpdateCompanionBuilder,
      (
        LocalChatChannel,
        BaseReferences<_$LocalDatabase, $ChatChannelsTable, LocalChatChannel>,
      ),
      LocalChatChannel,
      PrefetchHooks Function()
    >;
typedef $$ChatMessagesTableCreateCompanionBuilder =
    ChatMessagesCompanion Function({
      required String id,
      required String channelId,
      required String authorUserId,
      required String authorLabel,
      Value<String?> body,
      required String receivedAt,
      required bool withdrawn,
      required String record,
      required int syncEpoch,
      Value<int> rowid,
    });
typedef $$ChatMessagesTableUpdateCompanionBuilder =
    ChatMessagesCompanion Function({
      Value<String> id,
      Value<String> channelId,
      Value<String> authorUserId,
      Value<String> authorLabel,
      Value<String?> body,
      Value<String> receivedAt,
      Value<bool> withdrawn,
      Value<String> record,
      Value<int> syncEpoch,
      Value<int> rowid,
    });

class $$ChatMessagesTableFilterComposer
    extends Composer<_$LocalDatabase, $ChatMessagesTable> {
  $$ChatMessagesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get channelId => $composableBuilder(
    column: $table.channelId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get authorUserId => $composableBuilder(
    column: $table.authorUserId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get authorLabel => $composableBuilder(
    column: $table.authorLabel,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get body => $composableBuilder(
    column: $table.body,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get receivedAt => $composableBuilder(
    column: $table.receivedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get withdrawn => $composableBuilder(
    column: $table.withdrawn,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get record => $composableBuilder(
    column: $table.record,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnFilters(column),
  );
}

class $$ChatMessagesTableOrderingComposer
    extends Composer<_$LocalDatabase, $ChatMessagesTable> {
  $$ChatMessagesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get channelId => $composableBuilder(
    column: $table.channelId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get authorUserId => $composableBuilder(
    column: $table.authorUserId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get authorLabel => $composableBuilder(
    column: $table.authorLabel,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get body => $composableBuilder(
    column: $table.body,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get receivedAt => $composableBuilder(
    column: $table.receivedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get withdrawn => $composableBuilder(
    column: $table.withdrawn,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get record => $composableBuilder(
    column: $table.record,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$ChatMessagesTableAnnotationComposer
    extends Composer<_$LocalDatabase, $ChatMessagesTable> {
  $$ChatMessagesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get channelId =>
      $composableBuilder(column: $table.channelId, builder: (column) => column);

  GeneratedColumn<String> get authorUserId => $composableBuilder(
    column: $table.authorUserId,
    builder: (column) => column,
  );

  GeneratedColumn<String> get authorLabel => $composableBuilder(
    column: $table.authorLabel,
    builder: (column) => column,
  );

  GeneratedColumn<String> get body =>
      $composableBuilder(column: $table.body, builder: (column) => column);

  GeneratedColumn<String> get receivedAt => $composableBuilder(
    column: $table.receivedAt,
    builder: (column) => column,
  );

  GeneratedColumn<bool> get withdrawn =>
      $composableBuilder(column: $table.withdrawn, builder: (column) => column);

  GeneratedColumn<String> get record =>
      $composableBuilder(column: $table.record, builder: (column) => column);

  GeneratedColumn<int> get syncEpoch =>
      $composableBuilder(column: $table.syncEpoch, builder: (column) => column);
}

class $$ChatMessagesTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $ChatMessagesTable,
          LocalChatMessage,
          $$ChatMessagesTableFilterComposer,
          $$ChatMessagesTableOrderingComposer,
          $$ChatMessagesTableAnnotationComposer,
          $$ChatMessagesTableCreateCompanionBuilder,
          $$ChatMessagesTableUpdateCompanionBuilder,
          (
            LocalChatMessage,
            BaseReferences<
              _$LocalDatabase,
              $ChatMessagesTable,
              LocalChatMessage
            >,
          ),
          LocalChatMessage,
          PrefetchHooks Function()
        > {
  $$ChatMessagesTableTableManager(_$LocalDatabase db, $ChatMessagesTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$ChatMessagesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$ChatMessagesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$ChatMessagesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> channelId = const Value.absent(),
                Value<String> authorUserId = const Value.absent(),
                Value<String> authorLabel = const Value.absent(),
                Value<String?> body = const Value.absent(),
                Value<String> receivedAt = const Value.absent(),
                Value<bool> withdrawn = const Value.absent(),
                Value<String> record = const Value.absent(),
                Value<int> syncEpoch = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ChatMessagesCompanion(
                id: id,
                channelId: channelId,
                authorUserId: authorUserId,
                authorLabel: authorLabel,
                body: body,
                receivedAt: receivedAt,
                withdrawn: withdrawn,
                record: record,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String channelId,
                required String authorUserId,
                required String authorLabel,
                Value<String?> body = const Value.absent(),
                required String receivedAt,
                required bool withdrawn,
                required String record,
                required int syncEpoch,
                Value<int> rowid = const Value.absent(),
              }) => ChatMessagesCompanion.insert(
                id: id,
                channelId: channelId,
                authorUserId: authorUserId,
                authorLabel: authorLabel,
                body: body,
                receivedAt: receivedAt,
                withdrawn: withdrawn,
                record: record,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$ChatMessagesTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $ChatMessagesTable,
      LocalChatMessage,
      $$ChatMessagesTableFilterComposer,
      $$ChatMessagesTableOrderingComposer,
      $$ChatMessagesTableAnnotationComposer,
      $$ChatMessagesTableCreateCompanionBuilder,
      $$ChatMessagesTableUpdateCompanionBuilder,
      (
        LocalChatMessage,
        BaseReferences<_$LocalDatabase, $ChatMessagesTable, LocalChatMessage>,
      ),
      LocalChatMessage,
      PrefetchHooks Function()
    >;
typedef $$ContentItemsTableCreateCompanionBuilder =
    ContentItemsCompanion Function({
      required String id,
      Value<String?> branchId,
      required String kind,
      required String title,
      Value<String?> description,
      Value<String?> classId,
      Value<String?> subjectId,
      required String origin,
      required String language,
      required String visibility,
      Value<int?> durationSeconds,
      required String reviewState,
      required String updatedAt,
      required int syncEpoch,
      Value<int> rowid,
    });
typedef $$ContentItemsTableUpdateCompanionBuilder =
    ContentItemsCompanion Function({
      Value<String> id,
      Value<String?> branchId,
      Value<String> kind,
      Value<String> title,
      Value<String?> description,
      Value<String?> classId,
      Value<String?> subjectId,
      Value<String> origin,
      Value<String> language,
      Value<String> visibility,
      Value<int?> durationSeconds,
      Value<String> reviewState,
      Value<String> updatedAt,
      Value<int> syncEpoch,
      Value<int> rowid,
    });

class $$ContentItemsTableFilterComposer
    extends Composer<_$LocalDatabase, $ContentItemsTable> {
  $$ContentItemsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get branchId => $composableBuilder(
    column: $table.branchId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get kind => $composableBuilder(
    column: $table.kind,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get title => $composableBuilder(
    column: $table.title,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get description => $composableBuilder(
    column: $table.description,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get classId => $composableBuilder(
    column: $table.classId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get subjectId => $composableBuilder(
    column: $table.subjectId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get origin => $composableBuilder(
    column: $table.origin,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get language => $composableBuilder(
    column: $table.language,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get visibility => $composableBuilder(
    column: $table.visibility,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get durationSeconds => $composableBuilder(
    column: $table.durationSeconds,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get reviewState => $composableBuilder(
    column: $table.reviewState,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnFilters(column),
  );
}

class $$ContentItemsTableOrderingComposer
    extends Composer<_$LocalDatabase, $ContentItemsTable> {
  $$ContentItemsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get branchId => $composableBuilder(
    column: $table.branchId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get kind => $composableBuilder(
    column: $table.kind,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get title => $composableBuilder(
    column: $table.title,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get description => $composableBuilder(
    column: $table.description,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get classId => $composableBuilder(
    column: $table.classId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get subjectId => $composableBuilder(
    column: $table.subjectId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get origin => $composableBuilder(
    column: $table.origin,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get language => $composableBuilder(
    column: $table.language,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get visibility => $composableBuilder(
    column: $table.visibility,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get durationSeconds => $composableBuilder(
    column: $table.durationSeconds,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get reviewState => $composableBuilder(
    column: $table.reviewState,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$ContentItemsTableAnnotationComposer
    extends Composer<_$LocalDatabase, $ContentItemsTable> {
  $$ContentItemsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get branchId =>
      $composableBuilder(column: $table.branchId, builder: (column) => column);

  GeneratedColumn<String> get kind =>
      $composableBuilder(column: $table.kind, builder: (column) => column);

  GeneratedColumn<String> get title =>
      $composableBuilder(column: $table.title, builder: (column) => column);

  GeneratedColumn<String> get description => $composableBuilder(
    column: $table.description,
    builder: (column) => column,
  );

  GeneratedColumn<String> get classId =>
      $composableBuilder(column: $table.classId, builder: (column) => column);

  GeneratedColumn<String> get subjectId =>
      $composableBuilder(column: $table.subjectId, builder: (column) => column);

  GeneratedColumn<String> get origin =>
      $composableBuilder(column: $table.origin, builder: (column) => column);

  GeneratedColumn<String> get language =>
      $composableBuilder(column: $table.language, builder: (column) => column);

  GeneratedColumn<String> get visibility => $composableBuilder(
    column: $table.visibility,
    builder: (column) => column,
  );

  GeneratedColumn<int> get durationSeconds => $composableBuilder(
    column: $table.durationSeconds,
    builder: (column) => column,
  );

  GeneratedColumn<String> get reviewState => $composableBuilder(
    column: $table.reviewState,
    builder: (column) => column,
  );

  GeneratedColumn<String> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);

  GeneratedColumn<int> get syncEpoch =>
      $composableBuilder(column: $table.syncEpoch, builder: (column) => column);
}

class $$ContentItemsTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $ContentItemsTable,
          LocalContentItem,
          $$ContentItemsTableFilterComposer,
          $$ContentItemsTableOrderingComposer,
          $$ContentItemsTableAnnotationComposer,
          $$ContentItemsTableCreateCompanionBuilder,
          $$ContentItemsTableUpdateCompanionBuilder,
          (
            LocalContentItem,
            BaseReferences<
              _$LocalDatabase,
              $ContentItemsTable,
              LocalContentItem
            >,
          ),
          LocalContentItem,
          PrefetchHooks Function()
        > {
  $$ContentItemsTableTableManager(_$LocalDatabase db, $ContentItemsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$ContentItemsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$ContentItemsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$ContentItemsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String?> branchId = const Value.absent(),
                Value<String> kind = const Value.absent(),
                Value<String> title = const Value.absent(),
                Value<String?> description = const Value.absent(),
                Value<String?> classId = const Value.absent(),
                Value<String?> subjectId = const Value.absent(),
                Value<String> origin = const Value.absent(),
                Value<String> language = const Value.absent(),
                Value<String> visibility = const Value.absent(),
                Value<int?> durationSeconds = const Value.absent(),
                Value<String> reviewState = const Value.absent(),
                Value<String> updatedAt = const Value.absent(),
                Value<int> syncEpoch = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ContentItemsCompanion(
                id: id,
                branchId: branchId,
                kind: kind,
                title: title,
                description: description,
                classId: classId,
                subjectId: subjectId,
                origin: origin,
                language: language,
                visibility: visibility,
                durationSeconds: durationSeconds,
                reviewState: reviewState,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                Value<String?> branchId = const Value.absent(),
                required String kind,
                required String title,
                Value<String?> description = const Value.absent(),
                Value<String?> classId = const Value.absent(),
                Value<String?> subjectId = const Value.absent(),
                required String origin,
                required String language,
                required String visibility,
                Value<int?> durationSeconds = const Value.absent(),
                required String reviewState,
                required String updatedAt,
                required int syncEpoch,
                Value<int> rowid = const Value.absent(),
              }) => ContentItemsCompanion.insert(
                id: id,
                branchId: branchId,
                kind: kind,
                title: title,
                description: description,
                classId: classId,
                subjectId: subjectId,
                origin: origin,
                language: language,
                visibility: visibility,
                durationSeconds: durationSeconds,
                reviewState: reviewState,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$ContentItemsTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $ContentItemsTable,
      LocalContentItem,
      $$ContentItemsTableFilterComposer,
      $$ContentItemsTableOrderingComposer,
      $$ContentItemsTableAnnotationComposer,
      $$ContentItemsTableCreateCompanionBuilder,
      $$ContentItemsTableUpdateCompanionBuilder,
      (
        LocalContentItem,
        BaseReferences<_$LocalDatabase, $ContentItemsTable, LocalContentItem>,
      ),
      LocalContentItem,
      PrefetchHooks Function()
    >;
typedef $$ContentProgressRowsTableCreateCompanionBuilder =
    ContentProgressRowsCompanion Function({
      required String id,
      required String studentId,
      required String contentItemId,
      required int furthestPositionMs,
      required int watchedMs,
      Value<String?> completedAt,
      Value<int?> scorePercent,
      required int attempts,
      required String updatedAt,
      required int syncEpoch,
      Value<int> rowid,
    });
typedef $$ContentProgressRowsTableUpdateCompanionBuilder =
    ContentProgressRowsCompanion Function({
      Value<String> id,
      Value<String> studentId,
      Value<String> contentItemId,
      Value<int> furthestPositionMs,
      Value<int> watchedMs,
      Value<String?> completedAt,
      Value<int?> scorePercent,
      Value<int> attempts,
      Value<String> updatedAt,
      Value<int> syncEpoch,
      Value<int> rowid,
    });

class $$ContentProgressRowsTableFilterComposer
    extends Composer<_$LocalDatabase, $ContentProgressRowsTable> {
  $$ContentProgressRowsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get studentId => $composableBuilder(
    column: $table.studentId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get contentItemId => $composableBuilder(
    column: $table.contentItemId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get furthestPositionMs => $composableBuilder(
    column: $table.furthestPositionMs,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get watchedMs => $composableBuilder(
    column: $table.watchedMs,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get completedAt => $composableBuilder(
    column: $table.completedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get scorePercent => $composableBuilder(
    column: $table.scorePercent,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get attempts => $composableBuilder(
    column: $table.attempts,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnFilters(column),
  );
}

class $$ContentProgressRowsTableOrderingComposer
    extends Composer<_$LocalDatabase, $ContentProgressRowsTable> {
  $$ContentProgressRowsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get studentId => $composableBuilder(
    column: $table.studentId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get contentItemId => $composableBuilder(
    column: $table.contentItemId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get furthestPositionMs => $composableBuilder(
    column: $table.furthestPositionMs,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get watchedMs => $composableBuilder(
    column: $table.watchedMs,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get completedAt => $composableBuilder(
    column: $table.completedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get scorePercent => $composableBuilder(
    column: $table.scorePercent,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get attempts => $composableBuilder(
    column: $table.attempts,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get syncEpoch => $composableBuilder(
    column: $table.syncEpoch,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$ContentProgressRowsTableAnnotationComposer
    extends Composer<_$LocalDatabase, $ContentProgressRowsTable> {
  $$ContentProgressRowsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get studentId =>
      $composableBuilder(column: $table.studentId, builder: (column) => column);

  GeneratedColumn<String> get contentItemId => $composableBuilder(
    column: $table.contentItemId,
    builder: (column) => column,
  );

  GeneratedColumn<int> get furthestPositionMs => $composableBuilder(
    column: $table.furthestPositionMs,
    builder: (column) => column,
  );

  GeneratedColumn<int> get watchedMs =>
      $composableBuilder(column: $table.watchedMs, builder: (column) => column);

  GeneratedColumn<String> get completedAt => $composableBuilder(
    column: $table.completedAt,
    builder: (column) => column,
  );

  GeneratedColumn<int> get scorePercent => $composableBuilder(
    column: $table.scorePercent,
    builder: (column) => column,
  );

  GeneratedColumn<int> get attempts =>
      $composableBuilder(column: $table.attempts, builder: (column) => column);

  GeneratedColumn<String> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);

  GeneratedColumn<int> get syncEpoch =>
      $composableBuilder(column: $table.syncEpoch, builder: (column) => column);
}

class $$ContentProgressRowsTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $ContentProgressRowsTable,
          LocalContentProgress,
          $$ContentProgressRowsTableFilterComposer,
          $$ContentProgressRowsTableOrderingComposer,
          $$ContentProgressRowsTableAnnotationComposer,
          $$ContentProgressRowsTableCreateCompanionBuilder,
          $$ContentProgressRowsTableUpdateCompanionBuilder,
          (
            LocalContentProgress,
            BaseReferences<
              _$LocalDatabase,
              $ContentProgressRowsTable,
              LocalContentProgress
            >,
          ),
          LocalContentProgress,
          PrefetchHooks Function()
        > {
  $$ContentProgressRowsTableTableManager(
    _$LocalDatabase db,
    $ContentProgressRowsTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$ContentProgressRowsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$ContentProgressRowsTableOrderingComposer(
                $db: db,
                $table: table,
              ),
          createComputedFieldComposer: () =>
              $$ContentProgressRowsTableAnnotationComposer(
                $db: db,
                $table: table,
              ),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String> studentId = const Value.absent(),
                Value<String> contentItemId = const Value.absent(),
                Value<int> furthestPositionMs = const Value.absent(),
                Value<int> watchedMs = const Value.absent(),
                Value<String?> completedAt = const Value.absent(),
                Value<int?> scorePercent = const Value.absent(),
                Value<int> attempts = const Value.absent(),
                Value<String> updatedAt = const Value.absent(),
                Value<int> syncEpoch = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ContentProgressRowsCompanion(
                id: id,
                studentId: studentId,
                contentItemId: contentItemId,
                furthestPositionMs: furthestPositionMs,
                watchedMs: watchedMs,
                completedAt: completedAt,
                scorePercent: scorePercent,
                attempts: attempts,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                required String studentId,
                required String contentItemId,
                required int furthestPositionMs,
                required int watchedMs,
                Value<String?> completedAt = const Value.absent(),
                Value<int?> scorePercent = const Value.absent(),
                required int attempts,
                required String updatedAt,
                required int syncEpoch,
                Value<int> rowid = const Value.absent(),
              }) => ContentProgressRowsCompanion.insert(
                id: id,
                studentId: studentId,
                contentItemId: contentItemId,
                furthestPositionMs: furthestPositionMs,
                watchedMs: watchedMs,
                completedAt: completedAt,
                scorePercent: scorePercent,
                attempts: attempts,
                updatedAt: updatedAt,
                syncEpoch: syncEpoch,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$ContentProgressRowsTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $ContentProgressRowsTable,
      LocalContentProgress,
      $$ContentProgressRowsTableFilterComposer,
      $$ContentProgressRowsTableOrderingComposer,
      $$ContentProgressRowsTableAnnotationComposer,
      $$ContentProgressRowsTableCreateCompanionBuilder,
      $$ContentProgressRowsTableUpdateCompanionBuilder,
      (
        LocalContentProgress,
        BaseReferences<
          _$LocalDatabase,
          $ContentProgressRowsTable,
          LocalContentProgress
        >,
      ),
      LocalContentProgress,
      PrefetchHooks Function()
    >;
typedef $$SyncStatesTableCreateCompanionBuilder =
    SyncStatesCompanion Function({
      required String feed,
      Value<String?> cursor,
      Value<int> epoch,
      Value<bool> resetting,
      Value<bool> denied,
      Value<DateTime?> lastPulledAt,
      Value<DateTime?> currentAt,
      Value<String?> lastError,
      Value<int> rowid,
    });
typedef $$SyncStatesTableUpdateCompanionBuilder =
    SyncStatesCompanion Function({
      Value<String> feed,
      Value<String?> cursor,
      Value<int> epoch,
      Value<bool> resetting,
      Value<bool> denied,
      Value<DateTime?> lastPulledAt,
      Value<DateTime?> currentAt,
      Value<String?> lastError,
      Value<int> rowid,
    });

class $$SyncStatesTableFilterComposer
    extends Composer<_$LocalDatabase, $SyncStatesTable> {
  $$SyncStatesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get feed => $composableBuilder(
    column: $table.feed,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get cursor => $composableBuilder(
    column: $table.cursor,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get epoch => $composableBuilder(
    column: $table.epoch,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get resetting => $composableBuilder(
    column: $table.resetting,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get denied => $composableBuilder(
    column: $table.denied,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get lastPulledAt => $composableBuilder(
    column: $table.lastPulledAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get currentAt => $composableBuilder(
    column: $table.currentAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get lastError => $composableBuilder(
    column: $table.lastError,
    builder: (column) => ColumnFilters(column),
  );
}

class $$SyncStatesTableOrderingComposer
    extends Composer<_$LocalDatabase, $SyncStatesTable> {
  $$SyncStatesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get feed => $composableBuilder(
    column: $table.feed,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get cursor => $composableBuilder(
    column: $table.cursor,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get epoch => $composableBuilder(
    column: $table.epoch,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get resetting => $composableBuilder(
    column: $table.resetting,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get denied => $composableBuilder(
    column: $table.denied,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get lastPulledAt => $composableBuilder(
    column: $table.lastPulledAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get currentAt => $composableBuilder(
    column: $table.currentAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get lastError => $composableBuilder(
    column: $table.lastError,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$SyncStatesTableAnnotationComposer
    extends Composer<_$LocalDatabase, $SyncStatesTable> {
  $$SyncStatesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get feed =>
      $composableBuilder(column: $table.feed, builder: (column) => column);

  GeneratedColumn<String> get cursor =>
      $composableBuilder(column: $table.cursor, builder: (column) => column);

  GeneratedColumn<int> get epoch =>
      $composableBuilder(column: $table.epoch, builder: (column) => column);

  GeneratedColumn<bool> get resetting =>
      $composableBuilder(column: $table.resetting, builder: (column) => column);

  GeneratedColumn<bool> get denied =>
      $composableBuilder(column: $table.denied, builder: (column) => column);

  GeneratedColumn<DateTime> get lastPulledAt => $composableBuilder(
    column: $table.lastPulledAt,
    builder: (column) => column,
  );

  GeneratedColumn<DateTime> get currentAt =>
      $composableBuilder(column: $table.currentAt, builder: (column) => column);

  GeneratedColumn<String> get lastError =>
      $composableBuilder(column: $table.lastError, builder: (column) => column);
}

class $$SyncStatesTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $SyncStatesTable,
          SyncStateRow,
          $$SyncStatesTableFilterComposer,
          $$SyncStatesTableOrderingComposer,
          $$SyncStatesTableAnnotationComposer,
          $$SyncStatesTableCreateCompanionBuilder,
          $$SyncStatesTableUpdateCompanionBuilder,
          (
            SyncStateRow,
            BaseReferences<_$LocalDatabase, $SyncStatesTable, SyncStateRow>,
          ),
          SyncStateRow,
          PrefetchHooks Function()
        > {
  $$SyncStatesTableTableManager(_$LocalDatabase db, $SyncStatesTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$SyncStatesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$SyncStatesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$SyncStatesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> feed = const Value.absent(),
                Value<String?> cursor = const Value.absent(),
                Value<int> epoch = const Value.absent(),
                Value<bool> resetting = const Value.absent(),
                Value<bool> denied = const Value.absent(),
                Value<DateTime?> lastPulledAt = const Value.absent(),
                Value<DateTime?> currentAt = const Value.absent(),
                Value<String?> lastError = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => SyncStatesCompanion(
                feed: feed,
                cursor: cursor,
                epoch: epoch,
                resetting: resetting,
                denied: denied,
                lastPulledAt: lastPulledAt,
                currentAt: currentAt,
                lastError: lastError,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String feed,
                Value<String?> cursor = const Value.absent(),
                Value<int> epoch = const Value.absent(),
                Value<bool> resetting = const Value.absent(),
                Value<bool> denied = const Value.absent(),
                Value<DateTime?> lastPulledAt = const Value.absent(),
                Value<DateTime?> currentAt = const Value.absent(),
                Value<String?> lastError = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => SyncStatesCompanion.insert(
                feed: feed,
                cursor: cursor,
                epoch: epoch,
                resetting: resetting,
                denied: denied,
                lastPulledAt: lastPulledAt,
                currentAt: currentAt,
                lastError: lastError,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$SyncStatesTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $SyncStatesTable,
      SyncStateRow,
      $$SyncStatesTableFilterComposer,
      $$SyncStatesTableOrderingComposer,
      $$SyncStatesTableAnnotationComposer,
      $$SyncStatesTableCreateCompanionBuilder,
      $$SyncStatesTableUpdateCompanionBuilder,
      (
        SyncStateRow,
        BaseReferences<_$LocalDatabase, $SyncStatesTable, SyncStateRow>,
      ),
      SyncStateRow,
      PrefetchHooks Function()
    >;
typedef $$OutboxEntriesTableCreateCompanionBuilder =
    OutboxEntriesCompanion Function({
      Value<int> id,
      required String kind,
      required String entity,
      required String idempotencyKey,
      required String payload,
      required String clientTs,
      required DateTime createdAt,
      required DateTime updatedAt,
      required OutboxState state,
      Value<int> attempts,
      Value<bool> solo,
      Value<String?> lastError,
    });
typedef $$OutboxEntriesTableUpdateCompanionBuilder =
    OutboxEntriesCompanion Function({
      Value<int> id,
      Value<String> kind,
      Value<String> entity,
      Value<String> idempotencyKey,
      Value<String> payload,
      Value<String> clientTs,
      Value<DateTime> createdAt,
      Value<DateTime> updatedAt,
      Value<OutboxState> state,
      Value<int> attempts,
      Value<bool> solo,
      Value<String?> lastError,
    });

class $$OutboxEntriesTableFilterComposer
    extends Composer<_$LocalDatabase, $OutboxEntriesTable> {
  $$OutboxEntriesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<int> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get kind => $composableBuilder(
    column: $table.kind,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get entity => $composableBuilder(
    column: $table.entity,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get idempotencyKey => $composableBuilder(
    column: $table.idempotencyKey,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get payload => $composableBuilder(
    column: $table.payload,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get clientTs => $composableBuilder(
    column: $table.clientTs,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get createdAt => $composableBuilder(
    column: $table.createdAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );

  ColumnWithTypeConverterFilters<OutboxState, OutboxState, String> get state =>
      $composableBuilder(
        column: $table.state,
        builder: (column) => ColumnWithTypeConverterFilters(column),
      );

  ColumnFilters<int> get attempts => $composableBuilder(
    column: $table.attempts,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get solo => $composableBuilder(
    column: $table.solo,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get lastError => $composableBuilder(
    column: $table.lastError,
    builder: (column) => ColumnFilters(column),
  );
}

class $$OutboxEntriesTableOrderingComposer
    extends Composer<_$LocalDatabase, $OutboxEntriesTable> {
  $$OutboxEntriesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<int> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get kind => $composableBuilder(
    column: $table.kind,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get entity => $composableBuilder(
    column: $table.entity,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get idempotencyKey => $composableBuilder(
    column: $table.idempotencyKey,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get payload => $composableBuilder(
    column: $table.payload,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get clientTs => $composableBuilder(
    column: $table.clientTs,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get createdAt => $composableBuilder(
    column: $table.createdAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get state => $composableBuilder(
    column: $table.state,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get attempts => $composableBuilder(
    column: $table.attempts,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get solo => $composableBuilder(
    column: $table.solo,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get lastError => $composableBuilder(
    column: $table.lastError,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$OutboxEntriesTableAnnotationComposer
    extends Composer<_$LocalDatabase, $OutboxEntriesTable> {
  $$OutboxEntriesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<int> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get kind =>
      $composableBuilder(column: $table.kind, builder: (column) => column);

  GeneratedColumn<String> get entity =>
      $composableBuilder(column: $table.entity, builder: (column) => column);

  GeneratedColumn<String> get idempotencyKey => $composableBuilder(
    column: $table.idempotencyKey,
    builder: (column) => column,
  );

  GeneratedColumn<String> get payload =>
      $composableBuilder(column: $table.payload, builder: (column) => column);

  GeneratedColumn<String> get clientTs =>
      $composableBuilder(column: $table.clientTs, builder: (column) => column);

  GeneratedColumn<DateTime> get createdAt =>
      $composableBuilder(column: $table.createdAt, builder: (column) => column);

  GeneratedColumn<DateTime> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);

  GeneratedColumnWithTypeConverter<OutboxState, String> get state =>
      $composableBuilder(column: $table.state, builder: (column) => column);

  GeneratedColumn<int> get attempts =>
      $composableBuilder(column: $table.attempts, builder: (column) => column);

  GeneratedColumn<bool> get solo =>
      $composableBuilder(column: $table.solo, builder: (column) => column);

  GeneratedColumn<String> get lastError =>
      $composableBuilder(column: $table.lastError, builder: (column) => column);
}

class $$OutboxEntriesTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $OutboxEntriesTable,
          OutboxEntry,
          $$OutboxEntriesTableFilterComposer,
          $$OutboxEntriesTableOrderingComposer,
          $$OutboxEntriesTableAnnotationComposer,
          $$OutboxEntriesTableCreateCompanionBuilder,
          $$OutboxEntriesTableUpdateCompanionBuilder,
          (
            OutboxEntry,
            BaseReferences<_$LocalDatabase, $OutboxEntriesTable, OutboxEntry>,
          ),
          OutboxEntry,
          PrefetchHooks Function()
        > {
  $$OutboxEntriesTableTableManager(
    _$LocalDatabase db,
    $OutboxEntriesTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$OutboxEntriesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$OutboxEntriesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$OutboxEntriesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<int> id = const Value.absent(),
                Value<String> kind = const Value.absent(),
                Value<String> entity = const Value.absent(),
                Value<String> idempotencyKey = const Value.absent(),
                Value<String> payload = const Value.absent(),
                Value<String> clientTs = const Value.absent(),
                Value<DateTime> createdAt = const Value.absent(),
                Value<DateTime> updatedAt = const Value.absent(),
                Value<OutboxState> state = const Value.absent(),
                Value<int> attempts = const Value.absent(),
                Value<bool> solo = const Value.absent(),
                Value<String?> lastError = const Value.absent(),
              }) => OutboxEntriesCompanion(
                id: id,
                kind: kind,
                entity: entity,
                idempotencyKey: idempotencyKey,
                payload: payload,
                clientTs: clientTs,
                createdAt: createdAt,
                updatedAt: updatedAt,
                state: state,
                attempts: attempts,
                solo: solo,
                lastError: lastError,
              ),
          createCompanionCallback:
              ({
                Value<int> id = const Value.absent(),
                required String kind,
                required String entity,
                required String idempotencyKey,
                required String payload,
                required String clientTs,
                required DateTime createdAt,
                required DateTime updatedAt,
                required OutboxState state,
                Value<int> attempts = const Value.absent(),
                Value<bool> solo = const Value.absent(),
                Value<String?> lastError = const Value.absent(),
              }) => OutboxEntriesCompanion.insert(
                id: id,
                kind: kind,
                entity: entity,
                idempotencyKey: idempotencyKey,
                payload: payload,
                clientTs: clientTs,
                createdAt: createdAt,
                updatedAt: updatedAt,
                state: state,
                attempts: attempts,
                solo: solo,
                lastError: lastError,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$OutboxEntriesTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $OutboxEntriesTable,
      OutboxEntry,
      $$OutboxEntriesTableFilterComposer,
      $$OutboxEntriesTableOrderingComposer,
      $$OutboxEntriesTableAnnotationComposer,
      $$OutboxEntriesTableCreateCompanionBuilder,
      $$OutboxEntriesTableUpdateCompanionBuilder,
      (
        OutboxEntry,
        BaseReferences<_$LocalDatabase, $OutboxEntriesTable, OutboxEntry>,
      ),
      OutboxEntry,
      PrefetchHooks Function()
    >;
typedef $$LessonTalliesTableCreateCompanionBuilder =
    LessonTalliesCompanion Function({
      required String studentId,
      required String contentItemId,
      required int furthestPositionMs,
      required int watchedMs,
      required bool completed,
      required String clientTs,
      required int rev,
      Value<int> rowid,
    });
typedef $$LessonTalliesTableUpdateCompanionBuilder =
    LessonTalliesCompanion Function({
      Value<String> studentId,
      Value<String> contentItemId,
      Value<int> furthestPositionMs,
      Value<int> watchedMs,
      Value<bool> completed,
      Value<String> clientTs,
      Value<int> rev,
      Value<int> rowid,
    });

class $$LessonTalliesTableFilterComposer
    extends Composer<_$LocalDatabase, $LessonTalliesTable> {
  $$LessonTalliesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get studentId => $composableBuilder(
    column: $table.studentId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get contentItemId => $composableBuilder(
    column: $table.contentItemId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get furthestPositionMs => $composableBuilder(
    column: $table.furthestPositionMs,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get watchedMs => $composableBuilder(
    column: $table.watchedMs,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get completed => $composableBuilder(
    column: $table.completed,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get clientTs => $composableBuilder(
    column: $table.clientTs,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get rev => $composableBuilder(
    column: $table.rev,
    builder: (column) => ColumnFilters(column),
  );
}

class $$LessonTalliesTableOrderingComposer
    extends Composer<_$LocalDatabase, $LessonTalliesTable> {
  $$LessonTalliesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get studentId => $composableBuilder(
    column: $table.studentId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get contentItemId => $composableBuilder(
    column: $table.contentItemId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get furthestPositionMs => $composableBuilder(
    column: $table.furthestPositionMs,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get watchedMs => $composableBuilder(
    column: $table.watchedMs,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get completed => $composableBuilder(
    column: $table.completed,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get clientTs => $composableBuilder(
    column: $table.clientTs,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get rev => $composableBuilder(
    column: $table.rev,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$LessonTalliesTableAnnotationComposer
    extends Composer<_$LocalDatabase, $LessonTalliesTable> {
  $$LessonTalliesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get studentId =>
      $composableBuilder(column: $table.studentId, builder: (column) => column);

  GeneratedColumn<String> get contentItemId => $composableBuilder(
    column: $table.contentItemId,
    builder: (column) => column,
  );

  GeneratedColumn<int> get furthestPositionMs => $composableBuilder(
    column: $table.furthestPositionMs,
    builder: (column) => column,
  );

  GeneratedColumn<int> get watchedMs =>
      $composableBuilder(column: $table.watchedMs, builder: (column) => column);

  GeneratedColumn<bool> get completed =>
      $composableBuilder(column: $table.completed, builder: (column) => column);

  GeneratedColumn<String> get clientTs =>
      $composableBuilder(column: $table.clientTs, builder: (column) => column);

  GeneratedColumn<int> get rev =>
      $composableBuilder(column: $table.rev, builder: (column) => column);
}

class $$LessonTalliesTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $LessonTalliesTable,
          LessonTallyRow,
          $$LessonTalliesTableFilterComposer,
          $$LessonTalliesTableOrderingComposer,
          $$LessonTalliesTableAnnotationComposer,
          $$LessonTalliesTableCreateCompanionBuilder,
          $$LessonTalliesTableUpdateCompanionBuilder,
          (
            LessonTallyRow,
            BaseReferences<
              _$LocalDatabase,
              $LessonTalliesTable,
              LessonTallyRow
            >,
          ),
          LessonTallyRow,
          PrefetchHooks Function()
        > {
  $$LessonTalliesTableTableManager(
    _$LocalDatabase db,
    $LessonTalliesTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$LessonTalliesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$LessonTalliesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$LessonTalliesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> studentId = const Value.absent(),
                Value<String> contentItemId = const Value.absent(),
                Value<int> furthestPositionMs = const Value.absent(),
                Value<int> watchedMs = const Value.absent(),
                Value<bool> completed = const Value.absent(),
                Value<String> clientTs = const Value.absent(),
                Value<int> rev = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => LessonTalliesCompanion(
                studentId: studentId,
                contentItemId: contentItemId,
                furthestPositionMs: furthestPositionMs,
                watchedMs: watchedMs,
                completed: completed,
                clientTs: clientTs,
                rev: rev,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String studentId,
                required String contentItemId,
                required int furthestPositionMs,
                required int watchedMs,
                required bool completed,
                required String clientTs,
                required int rev,
                Value<int> rowid = const Value.absent(),
              }) => LessonTalliesCompanion.insert(
                studentId: studentId,
                contentItemId: contentItemId,
                furthestPositionMs: furthestPositionMs,
                watchedMs: watchedMs,
                completed: completed,
                clientTs: clientTs,
                rev: rev,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$LessonTalliesTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $LessonTalliesTable,
      LessonTallyRow,
      $$LessonTalliesTableFilterComposer,
      $$LessonTalliesTableOrderingComposer,
      $$LessonTalliesTableAnnotationComposer,
      $$LessonTalliesTableCreateCompanionBuilder,
      $$LessonTalliesTableUpdateCompanionBuilder,
      (
        LessonTallyRow,
        BaseReferences<_$LocalDatabase, $LessonTalliesTable, LessonTallyRow>,
      ),
      LessonTallyRow,
      PrefetchHooks Function()
    >;
typedef $$RegisterDraftsTableCreateCompanionBuilder =
    RegisterDraftsCompanion Function({
      required String sectionId,
      required String date,
      Value<String> periodId,
      required String studentId,
      Value<String?> state,
      Value<String?> note,
      Value<bool> clearNote,
      required DateTime updatedAt,
      Value<int> rowid,
    });
typedef $$RegisterDraftsTableUpdateCompanionBuilder =
    RegisterDraftsCompanion Function({
      Value<String> sectionId,
      Value<String> date,
      Value<String> periodId,
      Value<String> studentId,
      Value<String?> state,
      Value<String?> note,
      Value<bool> clearNote,
      Value<DateTime> updatedAt,
      Value<int> rowid,
    });

class $$RegisterDraftsTableFilterComposer
    extends Composer<_$LocalDatabase, $RegisterDraftsTable> {
  $$RegisterDraftsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get sectionId => $composableBuilder(
    column: $table.sectionId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get date => $composableBuilder(
    column: $table.date,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get periodId => $composableBuilder(
    column: $table.periodId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get studentId => $composableBuilder(
    column: $table.studentId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get state => $composableBuilder(
    column: $table.state,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get note => $composableBuilder(
    column: $table.note,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<bool> get clearNote => $composableBuilder(
    column: $table.clearNote,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$RegisterDraftsTableOrderingComposer
    extends Composer<_$LocalDatabase, $RegisterDraftsTable> {
  $$RegisterDraftsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get sectionId => $composableBuilder(
    column: $table.sectionId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get date => $composableBuilder(
    column: $table.date,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get periodId => $composableBuilder(
    column: $table.periodId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get studentId => $composableBuilder(
    column: $table.studentId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get state => $composableBuilder(
    column: $table.state,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get note => $composableBuilder(
    column: $table.note,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<bool> get clearNote => $composableBuilder(
    column: $table.clearNote,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$RegisterDraftsTableAnnotationComposer
    extends Composer<_$LocalDatabase, $RegisterDraftsTable> {
  $$RegisterDraftsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get sectionId =>
      $composableBuilder(column: $table.sectionId, builder: (column) => column);

  GeneratedColumn<String> get date =>
      $composableBuilder(column: $table.date, builder: (column) => column);

  GeneratedColumn<String> get periodId =>
      $composableBuilder(column: $table.periodId, builder: (column) => column);

  GeneratedColumn<String> get studentId =>
      $composableBuilder(column: $table.studentId, builder: (column) => column);

  GeneratedColumn<String> get state =>
      $composableBuilder(column: $table.state, builder: (column) => column);

  GeneratedColumn<String> get note =>
      $composableBuilder(column: $table.note, builder: (column) => column);

  GeneratedColumn<bool> get clearNote =>
      $composableBuilder(column: $table.clearNote, builder: (column) => column);

  GeneratedColumn<DateTime> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);
}

class $$RegisterDraftsTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $RegisterDraftsTable,
          RegisterDraftRow,
          $$RegisterDraftsTableFilterComposer,
          $$RegisterDraftsTableOrderingComposer,
          $$RegisterDraftsTableAnnotationComposer,
          $$RegisterDraftsTableCreateCompanionBuilder,
          $$RegisterDraftsTableUpdateCompanionBuilder,
          (
            RegisterDraftRow,
            BaseReferences<
              _$LocalDatabase,
              $RegisterDraftsTable,
              RegisterDraftRow
            >,
          ),
          RegisterDraftRow,
          PrefetchHooks Function()
        > {
  $$RegisterDraftsTableTableManager(
    _$LocalDatabase db,
    $RegisterDraftsTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$RegisterDraftsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$RegisterDraftsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$RegisterDraftsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> sectionId = const Value.absent(),
                Value<String> date = const Value.absent(),
                Value<String> periodId = const Value.absent(),
                Value<String> studentId = const Value.absent(),
                Value<String?> state = const Value.absent(),
                Value<String?> note = const Value.absent(),
                Value<bool> clearNote = const Value.absent(),
                Value<DateTime> updatedAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => RegisterDraftsCompanion(
                sectionId: sectionId,
                date: date,
                periodId: periodId,
                studentId: studentId,
                state: state,
                note: note,
                clearNote: clearNote,
                updatedAt: updatedAt,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String sectionId,
                required String date,
                Value<String> periodId = const Value.absent(),
                required String studentId,
                Value<String?> state = const Value.absent(),
                Value<String?> note = const Value.absent(),
                Value<bool> clearNote = const Value.absent(),
                required DateTime updatedAt,
                Value<int> rowid = const Value.absent(),
              }) => RegisterDraftsCompanion.insert(
                sectionId: sectionId,
                date: date,
                periodId: periodId,
                studentId: studentId,
                state: state,
                note: note,
                clearNote: clearNote,
                updatedAt: updatedAt,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$RegisterDraftsTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $RegisterDraftsTable,
      RegisterDraftRow,
      $$RegisterDraftsTableFilterComposer,
      $$RegisterDraftsTableOrderingComposer,
      $$RegisterDraftsTableAnnotationComposer,
      $$RegisterDraftsTableCreateCompanionBuilder,
      $$RegisterDraftsTableUpdateCompanionBuilder,
      (
        RegisterDraftRow,
        BaseReferences<_$LocalDatabase, $RegisterDraftsTable, RegisterDraftRow>,
      ),
      RegisterDraftRow,
      PrefetchHooks Function()
    >;
typedef $$ReadCachesTableCreateCompanionBuilder =
    ReadCachesCompanion Function({
      required String key,
      required String json,
      required DateTime savedAt,
      Value<int> rowid,
    });
typedef $$ReadCachesTableUpdateCompanionBuilder =
    ReadCachesCompanion Function({
      Value<String> key,
      Value<String> json,
      Value<DateTime> savedAt,
      Value<int> rowid,
    });

class $$ReadCachesTableFilterComposer
    extends Composer<_$LocalDatabase, $ReadCachesTable> {
  $$ReadCachesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get key => $composableBuilder(
    column: $table.key,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get json => $composableBuilder(
    column: $table.json,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get savedAt => $composableBuilder(
    column: $table.savedAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$ReadCachesTableOrderingComposer
    extends Composer<_$LocalDatabase, $ReadCachesTable> {
  $$ReadCachesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get key => $composableBuilder(
    column: $table.key,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get json => $composableBuilder(
    column: $table.json,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get savedAt => $composableBuilder(
    column: $table.savedAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$ReadCachesTableAnnotationComposer
    extends Composer<_$LocalDatabase, $ReadCachesTable> {
  $$ReadCachesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get key =>
      $composableBuilder(column: $table.key, builder: (column) => column);

  GeneratedColumn<String> get json =>
      $composableBuilder(column: $table.json, builder: (column) => column);

  GeneratedColumn<DateTime> get savedAt =>
      $composableBuilder(column: $table.savedAt, builder: (column) => column);
}

class $$ReadCachesTableTableManager
    extends
        RootTableManager<
          _$LocalDatabase,
          $ReadCachesTable,
          ReadCacheRow,
          $$ReadCachesTableFilterComposer,
          $$ReadCachesTableOrderingComposer,
          $$ReadCachesTableAnnotationComposer,
          $$ReadCachesTableCreateCompanionBuilder,
          $$ReadCachesTableUpdateCompanionBuilder,
          (
            ReadCacheRow,
            BaseReferences<_$LocalDatabase, $ReadCachesTable, ReadCacheRow>,
          ),
          ReadCacheRow,
          PrefetchHooks Function()
        > {
  $$ReadCachesTableTableManager(_$LocalDatabase db, $ReadCachesTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$ReadCachesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$ReadCachesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$ReadCachesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> key = const Value.absent(),
                Value<String> json = const Value.absent(),
                Value<DateTime> savedAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => ReadCachesCompanion(
                key: key,
                json: json,
                savedAt: savedAt,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String key,
                required String json,
                required DateTime savedAt,
                Value<int> rowid = const Value.absent(),
              }) => ReadCachesCompanion.insert(
                key: key,
                json: json,
                savedAt: savedAt,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map((e) => (e.readTable(table), BaseReferences(db, table, e)))
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$ReadCachesTableProcessedTableManager =
    ProcessedTableManager<
      _$LocalDatabase,
      $ReadCachesTable,
      ReadCacheRow,
      $$ReadCachesTableFilterComposer,
      $$ReadCachesTableOrderingComposer,
      $$ReadCachesTableAnnotationComposer,
      $$ReadCachesTableCreateCompanionBuilder,
      $$ReadCachesTableUpdateCompanionBuilder,
      (
        ReadCacheRow,
        BaseReferences<_$LocalDatabase, $ReadCachesTable, ReadCacheRow>,
      ),
      ReadCacheRow,
      PrefetchHooks Function()
    >;

class $LocalDatabaseManager {
  final _$LocalDatabase _db;
  $LocalDatabaseManager(this._db);
  $$StudentsTableTableManager get students =>
      $$StudentsTableTableManager(_db, _db.students);
  $$SectionsTableTableManager get sections =>
      $$SectionsTableTableManager(_db, _db.sections);
  $$SchoolClassesTableTableManager get schoolClasses =>
      $$SchoolClassesTableTableManager(_db, _db.schoolClasses);
  $$AttendanceMarksTableTableManager get attendanceMarks =>
      $$AttendanceMarksTableTableManager(_db, _db.attendanceMarks);
  $$TimetableEntriesTableTableManager get timetableEntries =>
      $$TimetableEntriesTableTableManager(_db, _db.timetableEntries);
  $$ExamResultsTableTableManager get examResults =>
      $$ExamResultsTableTableManager(_db, _db.examResults);
  $$ChatChannelsTableTableManager get chatChannels =>
      $$ChatChannelsTableTableManager(_db, _db.chatChannels);
  $$ChatMessagesTableTableManager get chatMessages =>
      $$ChatMessagesTableTableManager(_db, _db.chatMessages);
  $$ContentItemsTableTableManager get contentItems =>
      $$ContentItemsTableTableManager(_db, _db.contentItems);
  $$ContentProgressRowsTableTableManager get contentProgressRows =>
      $$ContentProgressRowsTableTableManager(_db, _db.contentProgressRows);
  $$SyncStatesTableTableManager get syncStates =>
      $$SyncStatesTableTableManager(_db, _db.syncStates);
  $$OutboxEntriesTableTableManager get outboxEntries =>
      $$OutboxEntriesTableTableManager(_db, _db.outboxEntries);
  $$LessonTalliesTableTableManager get lessonTallies =>
      $$LessonTalliesTableTableManager(_db, _db.lessonTallies);
  $$RegisterDraftsTableTableManager get registerDrafts =>
      $$RegisterDraftsTableTableManager(_db, _db.registerDrafts);
  $$ReadCachesTableTableManager get readCaches =>
      $$ReadCachesTableTableManager(_db, _db.readCaches);
}
