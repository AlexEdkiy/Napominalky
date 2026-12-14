package ru.napominalky.voice

import android.Manifest
import android.content.pm.PackageManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference

class VoiceModule : Module() {
  private val worker = Executors.newSingleThreadExecutor()
  private val current = AtomicReference<Dictation?>(null)
  private val context get() = requireNotNull(appContext.reactContext)
  private val root get() = File(context.noBackupFilesDir, "voice")
  private fun pack(lang: String) = when (lang) {
    "ru" -> VoiceModel.RU
    "en" -> VoiceModel.EN
    else -> error("language")
  }

  override fun definition() = ModuleDefinition {
    Name("NapominalkyVoice")
    Events("onVoice")
    Function("installed") { language: String -> pack(language).directory(root).isDirectory }
    Function("start") { id: String, language: String, download: Boolean ->
      val model = pack(language)
      val session = Dictation(id)
      if (!current.compareAndSet(null, session)) return@Function false
      worker.execute { runSession(session, model, download) }
      true
    }
    Function("stop") { id: String ->
      current.get()?.takeIf { it.id == id }?.stopping = true
    }
    Function("cancel") { id: String ->
      current.get()?.takeIf { it.id == id }?.cancelled = true
    }
    OnActivityEntersBackground { current.get()?.cancelled = true }
    OnDestroy {
      current.getAndSet(null)?.cancelled = true
      worker.shutdownNow()
    }
  }

  private fun runSession(session: Dictation, model: VoiceModel, download: Boolean) {
    fun emit(state: String, text: List<String> = emptyList(), percent: Int = 0) {
      if (!session.cancelled) sendEvent("onVoice", mapOf(
        "id" to session.id, "state" to state, "text" to text, "percent" to percent
      ))
    }
    try {
      session.checkActive()
      if (download) {
        var last = -1
        model.download(root) { percent ->
          session.checkActive()
          if (last != percent) emit("downloading", percent = percent)
          last = percent
        }
        emit("ready")
      } else {
        check(context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
        val lines = session.listen(model.directory(root)) { emit("listening", it) }
        emit("review", lines)
      }
    } catch (e: Exception) {
      emit(if (e.message == "storage") "storage" else "failed")
    } catch (_: LinkageError) {
      emit("failed")
    } finally {
      current.compareAndSet(session, null)
    }
  }
}
