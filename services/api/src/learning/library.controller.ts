import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
  UnsupportedMediaTypeException,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { ALLOWED_MEDIA_TYPES, LibraryService, MAX_MEDIA_BYTES, MAX_TEXT_IMAGE_BYTES } from './library.service';
import { LessonNotesService } from './lesson-notes.service';
import { GenerateLessonNotes, LessonNotesAndQuiz } from './lesson-notes.dto';
import {
  ContentDetail,
  ContentPage,
  ContentReviewDecision,
  CreateContentItem,
  LessonTranscript,
  LibraryQuery,
  PlaybackGrant,
  ReplaceTranscript,
  SavedTextLesson,
  SetTextLesson,
  TextImageUploaded,
  TextLesson,
  TranscriptSearchQuery,
  UpdateContentItem,
} from './learning.dto';

/**
 * The content library: the screen the handoff calls "Smart LMS /lms".
 *
 * Every route here names `smart_lms`, which is one of the ten modules in
 * authz/default-matrix.json and the only one that covers content, assignments
 * and progress. The levels are the matrix's own: a class teacher holds W and
 * uploads, an HOD and a principal hold A and approve, a parent holds R and
 * reads. Nothing in this module looks at a role name.
 */
@ApiTags('learning')
@Controller({ path: 'learning/content', version: '1' })
export class LibraryController {
  constructor(
    private readonly library: LibraryService,
    private readonly lessonNotes: LessonNotesService,
  ) {}

  @Get()
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listLibrary',
    summary: 'The content library',
    description:
      'Narrowed to the campuses this person works at, plus the school-wide items that ' +
      'belong to all of them. A caller with read access sees approved content only; ' +
      'pending and rejected items need write access, because reviewing is an authoring ' +
      'act - which is how a parent is kept away from the model’s unreviewed auto-notes ' +
      'without anything here naming a role.',
  })
  @ApiOkResponse({ type: ContentPage })
  @ApiForbiddenResponse({ description: 'No access to the content library.' })
  list(@Query() query: LibraryQuery, @Req() request: Request): Promise<ContentPage> {
    const { tenantId, userId } = this.caller(request);
    return this.library.list(tenantId, userId, query);
  }

  @Post()
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createContentItem',
    summary: 'Add something to the library',
    description:
      'Created pending review, whatever the origin says - a model’s auto-notes and a ' +
      'teacher’s chapter video both start here and neither can be put in front of a class ' +
      'until a named human approves it. A video must carry its length in seconds: the row ' +
      'has to exist before the bytes can be posted to it, and the player draws its ' +
      'progress bar against that number.',
  })
  @ApiCreatedResponse({ type: ContentDetail })
  @ApiUnprocessableEntityResponse({
    description: 'A video without a length, or anything else with one.',
  })
  create(@Body() body: CreateContentItem, @Req() request: Request): Promise<ContentDetail> {
    const { tenantId, userId } = this.caller(request);
    return this.library.create(tenantId, userId, body);
  }

  @Get(':id')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getContentItem',
    summary: 'One library item',
    description:
      'The object key is never returned. It is tenant-prefixed and opaque, and a client ' +
      'holding one would be a client that could ask the store for it directly - fetch a ' +
      'playback grant instead.',
  })
  @ApiOkResponse({ type: ContentDetail })
  @ApiNotFoundResponse({
    description:
      'No such item at this school - which is also the answer for an unapproved item to ' +
      'somebody who may only see approved ones. A reply that distinguished them would ' +
      'confirm the row exists.',
  })
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<ContentDetail> {
    const { tenantId, userId } = this.caller(request);
    return this.library.get(tenantId, userId, id);
  }

  @Patch(':id')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'updateContentItem',
    summary: 'Edit the description of a library item',
    description:
      'Metadata only, and it does not un-approve anything: a typo in a title is not a ' +
      'second review. Replacing the media does, and that is a different endpoint.',
  })
  @ApiOkResponse({ type: ContentDetail })
  @ApiNotFoundResponse({ description: 'No such item at this school.' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateContentItem,
    @Req() request: Request,
  ): Promise<ContentDetail> {
    const { tenantId, userId } = this.caller(request);
    return this.library.update(tenantId, userId, id, body);
  }

  @Post(':id/media')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @UseInterceptors(
    FileInterceptor('media', {
      /*
       * In memory, not on disk. The file store decides where bytes land, and
       * multer writing a temp file first would mean two places the lesson
       * exists and one of them nobody cleans up.
       *
       * It is also the real ceiling on this endpoint: the whole upload is a
       * Buffer in this process. See MAX_MEDIA_BYTES - the version that scales
       * is a presigned PUT straight to the bucket, which needs the bucket.
       */
      storage: memoryStorage(),
      limits: { fileSize: MAX_MEDIA_BYTES, files: 1 },
    }),
  )
  @ApiBearerAuth('tenant-jwt')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    operationId: 'uploadContentMedia',
    summary: 'Upload or replace the media behind a library item',
    description:
      'A video lesson: MP4, WebM, QuickTime, MP3 or M4A. A file lesson (notes, a pack): PDF, PowerPoint, Word, PNG, JPEG or WebP, at most 50 MB. Replacing the file behind approved content ' +
      'sends it back to pending and clears the reviewer’s name: an approval is a person ' +
      'saying they watched this one, and swapping the film underneath that sentence is the ' +
      'exact move that would get unreviewed material in front of a class.',
  })
  @ApiOkResponse({ type: ContentDetail })
  @ApiBadRequestResponse({ description: 'No file was sent.' })
  @ApiNotFoundResponse({ description: 'No such item at this school.' })
  setMedia(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<ContentDetail> {
    const { tenantId, userId } = this.caller(request);
    const media = (request as Request & { file?: { buffer: Buffer; mimetype: string } }).file;
    if (!media) throw new BadRequestException('No file was sent.');
    if (!(ALLOWED_MEDIA_TYPES as readonly string[]).includes(media.mimetype)) {
      throw new UnsupportedMediaTypeException(
        `${media.mimetype} is not something this player can serve. ` +
          `One of: ${ALLOWED_MEDIA_TYPES.join(', ')}.`,
      );
    }
    return this.library.setMedia(tenantId, userId, id, media.buffer, media.mimetype);
  }

  @Post(':id/review')
  /*
   * A, not W. Approving is the decision the whole gate exists for, and the
   * matrix gives A on smart_lms to the HOD and the principal - the two roles
   * the prototype's permission row shows. A teacher who holds W uploads and
   * cannot approve their own upload, which is the point.
   */
  @RequirePermission({ module: 'smart_lms', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'reviewContentItem',
    summary: 'Approve or turn down a library item',
    description:
      'The named human act. The reviewer is taken from the verified token and never from ' +
      'the body, so there is no field a request could set to put somebody else’s name on a ' +
      'decision - and the database refuses an approved row with no reviewer, so there is no ' +
      'path from a model to approved content whatever a handler believes it is doing. A ' +
      'rejection has to say why: the teacher whose video was turned down is the person who ' +
      'has to act on it.',
  })
  @ApiOkResponse({ type: ContentDetail })
  @ApiConflictResponse({ description: 'Already approved, or already rejected.' })
  @ApiUnprocessableEntityResponse({ description: 'A rejection with no reason.' })
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ContentReviewDecision,
    @Req() request: Request,
  ): Promise<ContentDetail> {
    const { tenantId, userId } = this.caller(request);
    return this.library.review(tenantId, userId, id, body);
  }

  @Get(':id/playback')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getPlaybackGrant',
    summary: 'A short-lived URL a <video> can load',
    description:
      'A video element does not send an Authorization header - the browser issues the range ' +
      'requests itself, from its own media stack, with whatever is in the URL. So the ' +
      'permission is checked here, once, and the reply is a signed link that can fetch ' +
      'exactly one object for ten minutes. It is not re-checked when it is redeemed: that ' +
      'is the trade a signed URL is, and the short life is the whole mitigation. A player ' +
      'that gets a 403 mid-lesson should ask for a fresh grant rather than stop.',
  })
  @ApiOkResponse({ type: PlaybackGrant })
  @ApiNotFoundResponse({ description: 'No such item, or it has no media to play.' })
  @ApiResponse({
    status: 402,
    description:
      'A premium lesson, and neither the caller nor a child they are guardian of holds a ' +
      'live entitlement to a course it is in. Buy the course; a refund takes this back.',
  })
  playback(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<PlaybackGrant> {
    const { tenantId, userId } = this.caller(request);
    return this.library.playback(tenantId, userId, id);
  }

  @Get(':id/text')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getTextLesson',
    summary: 'A text lesson: its body, and a short-lived link for each picture in it',
    description: 'Whoever may play the lesson may read it: the same gate as playback, the same 402 for a paid course.',
  })
  @ApiOkResponse({ type: TextLesson })
  @ApiNotFoundResponse({ description: 'No such item, or it is not a text lesson.' })
  @ApiResponse({ status: 402, description: 'A premium lesson in a course the caller does not hold.' })
  text(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<TextLesson> {
    const { tenantId, userId } = this.caller(request);
    return this.library.lessonText(tenantId, userId, id);
  }

  @Put(':id/text')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setTextLesson',
    summary: 'Write or rewrite a text lesson',
    description:
      'Sanitised before it is kept: HTML, pictures that are not this lesson\'s uploads and links other ' +
      'than http, https and mailto are removed, and the answer says how many. Each change is a new ' +
      'version, and a reviewed lesson goes back to review. Audited.',
  })
  @ApiOkResponse({ type: SavedTextLesson })
  @ApiNotFoundResponse({ description: 'No such item at this school.' })
  @ApiUnprocessableEntityResponse({ description: 'Not a text lesson, or nothing left to keep.' })
  setText(@Param('id', ParseUUIDPipe) id: string, @Body() body: SetTextLesson, @Req() request: Request): Promise<SavedTextLesson> {
    const { tenantId, userId } = this.caller(request);
    return this.library.setText(tenantId, userId, id, body.body);
  }

  @Post(':id/text/images')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @UseInterceptors(FileInterceptor('image', { storage: memoryStorage(), limits: { fileSize: MAX_TEXT_IMAGE_BYTES, files: 1 } }))
  @ApiBearerAuth('tenant-jwt')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    operationId: 'addTextLessonImage',
    summary: 'Upload a picture for a text lesson\'s body',
    description: 'PNG, JPEG, WebP or GIF, at most 5 MB. The answer is the Markdown to put in the body. Audited.',
  })
  @ApiCreatedResponse({ type: TextImageUploaded })
  @ApiBadRequestResponse({ description: 'No picture was sent.' })
  @ApiUnprocessableEntityResponse({ description: 'Not a text lesson, or not a picture.' })
  addTextImage(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<TextImageUploaded> {
    const { tenantId, userId } = this.caller(request);
    const image = (request as Request & { file?: { buffer: Buffer; mimetype: string } }).file;
    if (!image) throw new BadRequestException('No picture was sent.');
    return this.library.addTextImage(tenantId, userId, id, image.buffer, image.mimetype);
  }

  @Get(':id/transcript')
  @RequirePermission({ module: 'smart_lms', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getLessonTranscript',
    summary: 'The transcript, whole or searched',
    description:
      '"Search inside this lesson". Matched by the database’s own index over the cue ' +
      'bodies, so clicking a hit seeks the player to its timecode. totalCues is the whole ' +
      'transcript whatever the query matched, because "nothing in this lesson matches" and ' +
      '"this lesson has no transcript" are different empty states.',
  })
  @ApiOkResponse({ type: LessonTranscript })
  @ApiNotFoundResponse({ description: 'No such item at this school.' })
  transcript(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: TranscriptSearchQuery,
    @Req() request: Request,
  ): Promise<LessonTranscript> {
    const { tenantId, userId } = this.caller(request);
    return this.library.transcript(tenantId, userId, id, query.q);
  }

  @Put(':id/transcript')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'replaceLessonTranscript',
    summary: 'Replace a transcript wholesale',
    description:
      'PUT, not PATCH, and that is the decision the table was built around: a transcript is ' +
      'a machine’s best reading of a sound file, and the sound file is the thing of record. ' +
      'Re-running recognition with a better model, or a teacher correcting "the ' +
      'discriminate" to "the discriminant", replaces it - one that stayed frozen at the ' +
      'quality of whichever model ran first is a search index that gets worse every year ' +
      'while the lesson stays the same. Sending an empty list removes it. One transaction, ' +
      'so a job that dies halfway cannot leave half of each.',
  })
  @ApiOkResponse({ type: LessonTranscript })
  @ApiBadRequestResponse({ description: 'Two cues at one timecode, or a backwards cue.' })
  @ApiUnprocessableEntityResponse({
    description:
      'A cue past the end of the media, a transcript on untimed content, or a machine cue ' +
      'with no confidence.',
  })
  replaceTranscript(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReplaceTranscript,
    @Req() request: Request,
  ): Promise<LessonTranscript> {
    const { tenantId, userId } = this.caller(request);
    return this.library.replaceTranscript(tenantId, userId, id, body);
  }

  @Post(':id/notes-quiz')
  @RequirePermission({ module: 'smart_lms', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'generateLessonNotes',
    summary: 'Notes and a quiz from a lesson’s content, unconfirmed',
    description:
      'S4-AI-07. Claude writes structured notes and a quiz from text the teacher gives, a ' +
      'document’s text, or the lesson’s own transcript (nothing here transcribes audio). Each ' +
      'is an ai_proposal; nothing is committed. Confirm each through PATCH ' +
      '/v1/ai/proposals/{id}/confirm: the notes join the library pending review, the quiz’s ' +
      'questions join the bank as drafts that still need approving one by one. Needs the ' +
      'school’s Claude add-on (403 addon_disabled) under its monthly cap (403 ' +
      'addon_cap_reached). Asking again replaces the undecided pair before it.',
  })
  @ApiCreatedResponse({ type: LessonNotesAndQuiz })
  @ApiNotFoundResponse({ description: 'No such lesson at this school, or one the caller may not see.' })
  @ApiForbiddenResponse({ description: 'No smart_lms W, the add-on is off, or its cap is reached.' })
  @ApiUnprocessableEntityResponse({
    description: 'No content, no transcript, or a lesson with no subject.',
  })
  @ApiResponse({ status: 502, description: 'The model did not give a usable answer. Nothing was filed.' })
  @ApiResponse({ status: 504, description: 'The model did not answer in time. Nothing was filed.' })
  notesQuiz(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: GenerateLessonNotes,
    @Req() request: Request,
  ): Promise<LessonNotesAndQuiz> {
    const { tenantId, userId } = this.caller(request);
    return this.lessonNotes.generate(tenantId, userId, id, body);
  }

  /** The two things every handler here needs, refused together rather than twice. */
  private caller(request: Request): { tenantId: string; userId: string } {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return { tenantId: context.tenantId, userId: claims.sub };
  }
}
