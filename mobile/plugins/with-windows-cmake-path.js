const { withAppBuildGradle } = require('expo/config-plugins')

const CMAKE_DEFAULT_BLOCK = `        externalNativeBuild {
            cmake {
                arguments "-DCMAKE_OBJECT_PATH_MAX=100"
            }
        }`

const CMAKE_STAGING_BLOCK = `    externalNativeBuild {
        cmake {
            buildStagingDirectory file("C:/s")
        }
    }`

module.exports = function withWindowsCmakePath(config) {
  return withAppBuildGradle(config, (mod) => {
    let contents = mod.modResults.contents

    if (!contents.includes('-DCMAKE_OBJECT_PATH_MAX=100')) {
      contents = contents.replace(
        /(defaultConfig\s*\{[\s\S]*?versionName\s+"[^"]+")/,
        `$1\n${CMAKE_DEFAULT_BLOCK}`,
      )
    }

    if (!contents.includes('buildStagingDirectory file("C:/s")')) {
      contents = contents.replace(
        /(android\s*\{[\s\S]*?namespace\s+'[^']+')/,
        `$1\n${CMAKE_STAGING_BLOCK}`,
      )
    }

    mod.modResults.contents = contents
    return mod
  })
}
