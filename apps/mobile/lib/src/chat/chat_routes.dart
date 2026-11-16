import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';

import 'chat_list_screen.dart';
import 'chat_new_screen.dart';
import 'chat_search_screen.dart';
import 'chat_thread_screen.dart';

/// Messages' routes (S3-MOB-16), all inside every app. The static paths come
/// before `:id`, so "new" is never read as a conversation.
const chatListPath = '/messages';
const chatNewPath = '/messages/new';
const chatSearchPath = '/messages/search';
const chatArchivedPath = '/messages/archived';
String chatThreadPath(String id) => '/messages/$id';

/// The chat list as a screen of its own, for the apps where Messages is not a
/// tab (the student's and the teacher's). The list brings its own top bar -
/// title, actions, and here a back arrow - so the screen adds none.
List<RouteBase> chatRoutes(Flavor flavor) => [
  GoRoute(
    path: chatListPath,
    builder: (context, state) => Scaffold(
      body: SafeArea(top: false, child: ChatsTab(flavor: flavor)),
    ),
  ),
  GoRoute(
    path: chatNewPath,
    builder: (context, state) => const NewChatScreen(),
  ),
  GoRoute(
    path: chatSearchPath,
    builder: (context, state) => ChatSearchScreen(
      channelId: state.uri.queryParameters['channel'],
      channelName: state.uri.queryParameters['name'],
    ),
  ),
  GoRoute(
    path: chatArchivedPath,
    builder: (context, state) => const ArchivedChatsScreen(),
  ),
  GoRoute(
    path: '/messages/:id',
    builder: (context, state) => ChatThreadScreen(
      channelId: state.pathParameters['id']!,
      focusMessageId: state.uri.queryParameters['message'],
    ),
  ),
];
