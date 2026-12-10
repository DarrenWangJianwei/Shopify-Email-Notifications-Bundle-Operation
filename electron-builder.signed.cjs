module.exports = {
  extends: './electron-builder.yml',
  forceCodeSigning: true,
  mac: {
    identity: 'Jianwei Wang (L5WF4L253J)',
    hardenedRuntime: true,
    entitlements: 'desktop/entitlements.mac.plist',
    entitlementsInherit: 'desktop/entitlements.mac.plist',
    notarize: true
  }
};
