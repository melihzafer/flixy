module.exports = (api) => {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    // Reanimated v4 split the worklets plugin into its own package.
    // It must remain LAST in the plugins array.
    plugins: ['./babel/lucide-deep-imports', 'react-native-worklets/plugin'],
  };
};
