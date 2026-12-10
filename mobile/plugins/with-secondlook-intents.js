const fs = require('fs')
const path = require('path')
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withMainActivity,
  withMainApplication,
} = require('expo/config-plugins')

const MLKIT_DEP = '    implementation("com.google.mlkit:text-recognition:16.0.1")'

const HANDLER_KT = `package com.secondlook.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.IntentCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions

data class PendingSecondLookPayload(
  val actionType: String,
  val text: String,
  val error: String?,
  val launchedFromExternal: Boolean = true,
) {
  fun toWritableMap(): WritableMap = Arguments.createMap().apply {
    putString("actionType", actionType)
    putString("text", text)
    if (error != null) {
      putString("error", error)
    } else {
      putNull("error")
    }
    putBoolean("launchedFromExternal", launchedFromExternal)
  }
}

object SecondLookIntentHandler {
  private const val EXTRA_HANDLED = "secondlook_handled"
  private const val EVENT_NAME = "SecondLookIncomingIntent"

  private val lock = Any()
  private var reactContext: ReactApplicationContext? = null
  private var jsListenerReady: Boolean = false
  private var pendingPayload: PendingSecondLookPayload? = null

  fun attachReactContext(context: ReactApplicationContext) {
    synchronized(lock) {
      reactContext = context
      jsListenerReady = false
    }
  }

  fun detachReactContext(context: ReactApplicationContext) {
    synchronized(lock) {
      if (reactContext === context) {
        reactContext = null
        jsListenerReady = false
      }
    }
  }

  fun consumeInitialIntent(): WritableMap? {
    synchronized(lock) {
      jsListenerReady = true
      val payload = pendingPayload
      pendingPayload = null
      return payload?.toWritableMap()
    }
  }

  private fun deliverPayload(payload: PendingSecondLookPayload) {
    val activeContext: ReactApplicationContext?
    val canEmitNow: Boolean
    synchronized(lock) {
      activeContext = reactContext
      canEmitNow =
        jsListenerReady &&
          activeContext != null &&
          activeContext.hasActiveReactInstance()
      if (!canEmitNow) {
        pendingPayload = payload
      }
    }
    if (canEmitNow && activeContext != null) {
      activeContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(EVENT_NAME, payload.toWritableMap())
    }
  }

  fun handleIntent(context: Context, intent: Intent?) {
    if (intent == null) return
    val action = intent.action ?: return

    // Only handle Share Sheet and Text Selection intents; leave MWA / DevLauncher / VIEW untouched.
    if (action != Intent.ACTION_PROCESS_TEXT && action != Intent.ACTION_SEND) {
      return
    }
    if (intent.getBooleanExtra(EXTRA_HANDLED, false)) {
      return
    }

    if (action == Intent.ACTION_PROCESS_TEXT) {
      val selectedText = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()?.trim().orEmpty()
      intent.putExtra(EXTRA_HANDLED, true)
      if (selectedText.isEmpty()) {
        deliverPayload(
          PendingSecondLookPayload(
            actionType = "PROCESS_TEXT",
            text = "",
            error = "No text was provided from the text selection menu.",
          )
        )
      } else {
        deliverPayload(
          PendingSecondLookPayload(
            actionType = "PROCESS_TEXT",
            text = selectedText,
            error = null,
          )
        )
      }
      return
    }

    // Intent.ACTION_SEND
    val mimeType = intent.type.orEmpty()
    if (mimeType.startsWith("image/")) {
      val streamUri: Uri? =
        IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
          ?: intent.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.uri

      intent.putExtra(EXTRA_HANDLED, true)
      if (streamUri == null) {
        deliverPayload(
          PendingSecondLookPayload(
            actionType = "SEND_IMAGE",
            text = "",
            error = "Shared image did not include a readable URI.",
          )
        )
        return
      }

      runImageOcr(context.applicationContext, streamUri)
      return
    }

    val sharedText =
      intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim()
        ?: intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString()?.trim()
        ?: ""
    intent.putExtra(EXTRA_HANDLED, true)

    if (sharedText.isEmpty()) {
      deliverPayload(
        PendingSecondLookPayload(
          actionType = "SEND_TEXT",
          text = "",
          error = "Shared item contained no text or Solana link.",
        )
      )
    } else {
      deliverPayload(
        PendingSecondLookPayload(
          actionType = "SEND_TEXT",
          text = sharedText,
          error = null,
        )
      )
    }
  }

  private fun runImageOcr(appContext: Context, imageUri: Uri) {
    val inputImage = try {
      InputImage.fromFilePath(appContext, imageUri)
    } catch (e: Exception) {
      deliverPayload(
        PendingSecondLookPayload(
          actionType = "SEND_IMAGE",
          text = "",
          error = "Could not open shared screenshot: \${e.localizedMessage ?: "unreadable URI"}",
        )
      )
      return
    }

    val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    recognizer.process(inputImage)
      .addOnSuccessListener { visionText ->
        val extracted = visionText.text.trim()
        if (extracted.isEmpty()) {
          deliverPayload(
            PendingSecondLookPayload(
              actionType = "SEND_IMAGE",
              text = "",
              error = "No readable text found in shared screenshot.",
            )
          )
        } else {
          deliverPayload(
            PendingSecondLookPayload(
              actionType = "SEND_IMAGE",
              text = extracted,
              error = null,
            )
          )
        }
      }
      .addOnFailureListener { exc ->
        deliverPayload(
          PendingSecondLookPayload(
            actionType = "SEND_IMAGE",
            text = "",
            error = "On-device OCR failed: \${exc.localizedMessage ?: "unknown error"}",
          )
        )
      }
  }
}
`

const MODULE_KT = `package com.secondlook.app

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil

class SecondLookIntentModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  init {
    SecondLookIntentHandler.attachReactContext(reactContext)
  }

  override fun getName(): String = "SecondLookIntent"

  override fun invalidate() {
    SecondLookIntentHandler.detachReactContext(reactApplicationContext)
    super.invalidate()
  }

  @ReactMethod
  fun consumeInitialIntent(promise: Promise) {
    promise.resolve(SecondLookIntentHandler.consumeInitialIntent())
  }

  @ReactMethod
  fun finishOverlayFlow() {
    val activity = reactApplicationContext.currentActivity ?: return
    UiThreadUtil.runOnUiThread {
      activity.moveTaskToBack(true)
    }
  }

  @ReactMethod
  fun addListener(eventName: String) {
    // Required for NativeEventEmitter compatibility
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required for NativeEventEmitter compatibility
  }
}
`

const PACKAGE_KT = `package com.secondlook.app

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class SecondLookIntentPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    return listOf(SecondLookIntentModule(reactContext))
  }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
    return emptyList()
  }
}
`

function hasIntentAction(filter, actionName) {
  const actions = filter.action || []
  return actions.some((a) => a.$ && a.$['android:name'] === actionName)
}

module.exports = function withSecondLookIntents(config) {
  config = withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application?.[0]
    const mainActivity = app?.activity?.find((a) => a.$?.['android:name'] === '.MainActivity')
    if (!mainActivity) return mod

    mainActivity['intent-filter'] = mainActivity['intent-filter'] || []

    if (!mainActivity['intent-filter'].some((f) => hasIntentAction(f, 'android.intent.action.PROCESS_TEXT'))) {
      mainActivity['intent-filter'].push({
        $: { 'android:label': 'SecondLook' },
        action: [{ $: { 'android:name': 'android.intent.action.PROCESS_TEXT' } }],
        category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
        data: [{ $: { 'android:mimeType': 'text/plain' } }],
      })
    }

    if (!mainActivity['intent-filter'].some((f) => hasIntentAction(f, 'android.intent.action.SEND'))) {
      mainActivity['intent-filter'].push({
        $: { 'android:label': 'SecondLook' },
        action: [{ $: { 'android:name': 'android.intent.action.SEND' } }],
        category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
        data: [
          { $: { 'android:mimeType': 'text/plain' } },
          { $: { 'android:mimeType': 'image/*' } },
        ],
      })
    }

    return mod
  })

  config = withAppBuildGradle(config, (mod) => {
    let contents = mod.modResults.contents
    if (!contents.includes('com.google.mlkit:text-recognition')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        `dependencies {\n${MLKIT_DEP}`,
      )
    }
    mod.modResults.contents = contents
    return mod
  })

  config = withMainApplication(config, (mod) => {
    let contents = mod.modResults.contents
    if (!contents.includes('add(SecondLookIntentPackage())')) {
      contents = contents.replace(
        /(PackageList\(this\)\.packages\.apply\s*\{)/,
        `$1\n          add(SecondLookIntentPackage())`,
      )
    }
    mod.modResults.contents = contents
    return mod
  })

  config = withMainActivity(config, (mod) => {
    let contents = mod.modResults.contents
    if (!contents.includes('import android.content.Intent')) {
      contents = contents.replace(
        'import android.os.Build',
        'import android.content.Intent\nimport android.os.Build',
      )
    }
    if (!contents.includes('SecondLookIntentHandler.handleIntent(this, intent)')) {
      contents = contents.replace(
        'super.onCreate(null)',
        'super.onCreate(null)\n    SecondLookIntentHandler.handleIntent(this, intent)',
      )
    }
    if (!contents.includes('override fun onNewIntent(')) {
      contents = contents.replace(
        '  override fun getMainComponentName(): String = "main"',
        `  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    SecondLookIntentHandler.handleIntent(this, intent)
  }

  override fun getMainComponentName(): String = "main"`,
      )
    }
    mod.modResults.contents = contents
    return mod
  })

  config = withDangerousMod(config, [
    'android',
    async (mod) => {
      const kotlinDir = path.join(
        mod.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        'com',
        'secondlook',
        'app',
      )
      fs.mkdirSync(kotlinDir, { recursive: true })
      fs.writeFileSync(path.join(kotlinDir, 'SecondLookIntentHandler.kt'), HANDLER_KT, 'utf8')
      fs.writeFileSync(path.join(kotlinDir, 'SecondLookIntentModule.kt'), MODULE_KT, 'utf8')
      fs.writeFileSync(path.join(kotlinDir, 'SecondLookIntentPackage.kt'), PACKAGE_KT, 'utf8')
      return mod
    },
  ])

  return config
}
