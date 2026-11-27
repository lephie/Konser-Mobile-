import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, T } from './ui';
import { useAuth } from '../lib/auth';
import { colors } from '../constants/theme';

export default function GoogleButton({ title = 'Masuk dengan Google' }: { title?: string }) {
  const router = useRouter();
  const { loginWithGoogle } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const press = async () => {
    setError('');
    setLoading(true);
    const res = await loginWithGoogle();
    setLoading(false);

    if (res.ok) router.replace('/(tabs)/home');
    else if (res.message) setError(res.message); // no message = user cancelled
  };

  return (
    <View style={{ marginTop: 12 }}>
      <Button title={loading ? 'Memproses...' : title} variant="outline" onPress={press} disabled={loading} />
      {error ? <T style={{ color: colors.danger, fontSize: 12, marginTop: 6, textAlign: 'center' }}>{error}</T> : null}
    </View>
  );
}
