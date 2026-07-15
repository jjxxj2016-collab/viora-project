import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, kIsWeb, TargetPlatform;

class DefaultFirebaseOptions {
  static FirebaseOptions get currentPlatform {
    if (kIsWeb) {
      throw UnsupportedError(
        'Firebase options for Web have not been configured.',
      );
    }

    switch (defaultTargetPlatform) {
      case TargetPlatform.android:
        return android;
      default:
        throw UnsupportedError(
          'This platform is not configured.',
        );
    }
  }

  static const FirebaseOptions android = FirebaseOptions(
    apiKey: 'AIzaSyAkA1jhb_4Ja1caZfv_bUcCiyOhXRxQmtk',
    appId: '1:368119725278:android:632f7a06fb70a3ed0d964f',
    messagingSenderId: '368119725278',
    projectId: 'viora-9c64d',
    storageBucket: 'viora-9c64d.firebasestorage.app',
  );
}