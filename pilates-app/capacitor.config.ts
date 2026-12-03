import type { CapacitorConfig } from '@capacitor/cli';

const role = process.env.CAP_ROLE === 'coach' ? 'coach' : 'student';

const config: CapacitorConfig = {
  appId: role === 'coach' ? 'com.pilates.flow.coach' : 'com.pilates.flow.student',
  appName: role === 'coach' ? 'Pilates 老师端' : 'Pilates 学生端',
  webDir: 'dist',
  server: {
    androidScheme: 'http',
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
  },
};

export default config;
