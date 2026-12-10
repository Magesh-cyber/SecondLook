const fs = require('fs')
const path = require('path')
const { withAppBuildGradle, withDangerousMod } = require('expo/config-plugins')

const RELEASE_SIGNING_BLOCK = `        release {
            def storePath = findProperty("SECONDLOOK_UPLOAD_STORE_FILE") ?: System.getenv("SECONDLOOK_UPLOAD_STORE_FILE")
            def storePwd = findProperty("SECONDLOOK_UPLOAD_STORE_PASSWORD") ?: System.getenv("SECONDLOOK_UPLOAD_STORE_PASSWORD")
            def aliasVal = findProperty("SECONDLOOK_UPLOAD_KEY_ALIAS") ?: System.getenv("SECONDLOOK_UPLOAD_KEY_ALIAS")
            def keyPwd = findProperty("SECONDLOOK_UPLOAD_KEY_PASSWORD") ?: System.getenv("SECONDLOOK_UPLOAD_KEY_PASSWORD")
            if (storePath && storePwd && aliasVal && keyPwd) {
                storeFile file(storePath)
                storePassword storePwd
                keyAlias aliasVal
                keyPassword keyPwd
            }
        }`

const PROGUARD_MARKER = '# SecondLook release keep rules'
const PROGUARD_RULES = `
${PROGUARD_MARKER}
-keep class com.secondlook.app.** { *; }
-keepclassmembers class com.secondlook.app.** { @com.facebook.react.bridge.ReactMethod <methods>; }
-keep class com.solana.mobilewalletadapter.** { *; }
-keep class com.solanamobile.** { *; }
-keep class com.google.mlkit.** { *; }
-dontwarn com.google.mlkit.**
`

module.exports = function withReleaseSigning(config) {
  config = withAppBuildGradle(config, (mod) => {
    let contents = mod.modResults.contents

    if (!contents.includes('SECONDLOOK_UPLOAD_STORE_FILE')) {
      contents = contents.replace(
        /(signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\})/,
        `$1\n${RELEASE_SIGNING_BLOCK}`,
      )
    }

    if (!contents.includes('signingConfigs.release.storeFile != null')) {
      contents = contents.replace(
        /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/,
        `$1signingConfig (signingConfigs.release.storeFile != null ? signingConfigs.release : signingConfigs.debug)`,
      )
    }

    mod.modResults.contents = contents
    return mod
  })

  config = withDangerousMod(config, [
    'android',
    async (mod) => {
      const proguardPath = path.join(
        mod.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro',
      )
      const existing = fs.existsSync(proguardPath) ? fs.readFileSync(proguardPath, 'utf8') : ''
      if (!existing.includes(PROGUARD_MARKER)) {
        fs.writeFileSync(proguardPath, `${existing.trimEnd()}\n${PROGUARD_RULES}`, 'utf8')
      }
      return mod
    },
  ])

  return config
}
