import type { StorybookConfig } from '@storybook/react-vite';

export default {
  framework:'@storybook/react-vite',
  stories:['../studio/kit/*.stories.tsx'],
  core:{disableTelemetry:true,disableWhatsNewNotifications:true},
  features:{
    sidebarOnboardingChecklist:false,menuOnboardingChecklist:false,
    componentsManifest:false,docgenServer:false,experimentalChunkedPreviewRuntime:true
  },
  typescript:{reactDocgen:false}
} satisfies StorybookConfig;
