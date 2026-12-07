import 'package:shared_preferences/shared_preferences.dart';

/// The kinds of business Bahi offers during onboarding. The id is what is
/// stored; the words shown and spoken live in `explainer_text.dart`.
const businessKinds = <String>['retail', 'fashion', 'food', 'services', 'wholesale', 'manufacturing', 'other'];

bool isBusinessKind(String id) => businessKinds.contains(id);

/// What the owner picked, kept on the phone until the explainer has played.
class BusinessProfile {
  const BusinessProfile({required this.kind, required this.name, this.played = false});

  final String kind;
  final String name;
  final bool played;

  BusinessProfile copyWith({bool? played}) => BusinessProfile(kind: kind, name: name, played: played ?? this.played);
}

abstract class BusinessKindStore {
  Future<BusinessProfile?> load();
  Future<void> save(BusinessProfile profile);
}

class MemoryBusinessKindStore implements BusinessKindStore {
  BusinessProfile? saved;

  @override
  Future<BusinessProfile?> load() async => saved;

  @override
  Future<void> save(BusinessProfile profile) async => saved = profile;
}

class DeviceBusinessKindStore implements BusinessKindStore {
  const DeviceBusinessKindStore();

  static const _kind = 'business.kind';
  static const _name = 'business.kind.name';
  static const _played = 'business.kind.played';

  @override
  Future<BusinessProfile?> load() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final kind = prefs.getString(_kind) ?? '';
      if (!isBusinessKind(kind)) return null;
      return BusinessProfile(kind: kind, name: prefs.getString(_name) ?? '', played: prefs.getBool(_played) ?? false);
    } on Object {
      return null;
    }
  }

  @override
  Future<void> save(BusinessProfile profile) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_kind, profile.kind);
      await prefs.setString(_name, profile.name);
      await prefs.setBool(_played, profile.played);
    } on Object {
      return;
    }
  }
}

/// Where the picked kind is kept. Tests swap it for a memory store.
BusinessKindStore businessKindStore = const DeviceBusinessKindStore();
