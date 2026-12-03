import 'package:flutter/material.dart';

import 'app_state.dart';
import 'india/india_strings.dart';
import 'uae/uae_edition.dart';
import 'uae/uae_strings.dart';

Future<void> openOrSay(BuildContext context, Uri url) async {
  final state = AppScope.of(context);
  final messenger = ScaffoldMessenger.maybeOf(context);
  final address = url.scheme == 'mailto' ? url.path : '$url';
  final words = uaeEdition(context)
      ? UaeStrings.of(context).couldNotOpen(address)
      : inFormat(context, 'This phone could not open {address}.', {'address': address});
  var opened = false;
  try {
    opened = await state.openLink(url);
  } on Exception {
    opened = false;
  }
  if (!opened) messenger?.showSnackBar(SnackBar(content: Text(words)));
}
