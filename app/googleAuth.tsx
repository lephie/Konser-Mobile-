import { Redirect } from 'expo-router';

// Android also opens this route when the browser returns to the app.
// The login itself is finished in services/googleSignIn.ts
export default function GoogleAuth() {
  return <Redirect href="/" />;
}
