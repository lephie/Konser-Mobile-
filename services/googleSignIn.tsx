import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

const API_URL = process.env.EXPO_PUBLIC_API_URL;

/** Opens Google login in the browser. Returns null if the user closes it. */
export const startGoogleLogin = async () => {
  // Expo Go: exp://<pc-ip>:8081/--/google-auth
  const redirect = Linking.createURL('google-auth');
  console.log('Google redirect URI:', redirect);

  // only this app knows the verifier, so a stolen code is useless
  const verifier = Crypto.randomUUID() + Crypto.randomUUID();
  const challenge = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier);

  const url = `${API_URL}/auth/google/mobile?redirect=${encodeURIComponent(redirect)}&challenge=${challenge}`;
  const result = await WebBrowser.openAuthSessionAsync(url, redirect);
  if (result.type !== 'success') return null;

  const { code, error } = Linking.parse(result.url).queryParams ?? {};
  if (error) throw new Error(String(error));
  if (!code) throw new Error('Login Google gagal');

  return { code: String(code), verifier };
};
