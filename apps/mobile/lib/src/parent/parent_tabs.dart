import 'package:flutter/widgets.dart';

import 'bus_tab.dart';
import 'fees_tab.dart';

export 'parent_home.dart' show ParentHomeTab;

/// The parent app's own tabs (S3-MOB-06), by destination id, for the shell
/// in lib/src/home/homes.dart. Learn is the course store's and Messages is
/// S3-MOB-16's; they stay with the shared shell.
const Map<String, Widget> parentTabs = {'bus': BusTab(), 'fees': FeesTab()};
