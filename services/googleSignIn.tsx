import { GoogleSignin, isSuccessResponse } from '@react-native-google-signin/google-signin';

// must be the WEB client ID (not the Android one), same value as the backend GOOGLE_CLIENT_ID
GoogleSignin.configure({
  webClientId: process.env.GOOGLE_MOBILE_CLIENT_IDS,
});

/** Returns the Google ID token, or null if the user cancelled. */
export const getGoogleIdToken = async () => {
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const response = await GoogleSignin.signIn();
  if (!isSuccessResponse(response)) return null;
  if (!response.data.idToken) throw new Error('Google tidak mengirim idToken, cek webClientId');
  return response.data.idToken;
};

export const googleSignOut = async () => {
  try {
    await GoogleSignin.signOut();
  } catch (error) {
    console.log('Google sign out error', error);
  }
};
