/// Test builds only (--dart-define=MYCA_GUEST_TEST=true): shows "Continue
/// without signing in" on the sign-in screen. Never set for Play builds.
const guestTestBuild = bool.fromEnvironment('MYCA_GUEST_TEST');

class AppConfig {
  const AppConfig({
    required this.baseUrl,
    required this.clientToken,
    this.cloudUrl = '',
    this.googleServerClientId = '',
    this.oidcClientId = '',
  });

  static const fromEnvironment = AppConfig(
    baseUrl: String.fromEnvironment(
      'MYCA_API_URL',
      defaultValue: 'http://127.0.0.1:4780',
    ),
    clientToken: String.fromEnvironment('MYCA_API_TOKEN'),
    cloudUrl: String.fromEnvironment('MYCA_CLOUD_URL'),
    googleServerClientId: String.fromEnvironment('MYCA_GOOGLE_SERVER_CLIENT_ID'),
    oidcClientId: String.fromEnvironment('MYCA_OIDC_CLIENT_ID'),
  );

  final String baseUrl;
  final String clientToken;
  final String cloudUrl;
  final String googleServerClientId;
  final String oidcClientId;

  bool get hosted => cloudUrl.isNotEmpty;
}

String editionFor(String? flavor, {String defined = const String.fromEnvironment('MYCA_EDITION')}) {
  final pick = (defined.isNotEmpty ? defined : flavor ?? '').toUpperCase();
  return normalEdition(pick);
}

String normalEdition(String edition) => switch (edition.toUpperCase()) {
  'US' => 'US',
  'MY' => 'MY',
  'GB' || 'UK' => 'GB',
  'AE' || 'UAE' => 'AE',
  _ => 'IN',
};
