package ru.napominalky.voice

import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.SystemClock
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import java.io.File

internal class Dictation(val id: String) {
  @Volatile var cancelled = false
  @Volatile var stopping = false

  fun checkActive() = check(!cancelled) { "cancelled" }

  fun listen(directory: File, update: (List<String>) -> Unit): List<String> {
    val rate = 16000
    val mono = AudioFormat.CHANNEL_IN_MONO
    val pcm = AudioFormat.ENCODING_PCM_16BIT
    val result = mutableListOf<String>()
    fun append(json: String) {
      val text = JSONObject(json).optString("text").trim()
      if (text.isNotEmpty()) result.add(text)
    }
    checkActive()
    Model(directory.absolutePath).use { model ->
      Recognizer(model, rate.toFloat()).use { recognizer ->
        checkActive()
        if (stopping) return result
        val minimum = AudioRecord.getMinBufferSize(rate, mono, pcm)
        check(minimum > 0)
        val audio = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,
          rate, mono, pcm, maxOf(minimum, rate * 2))
        val buffer = ShortArray(1600)
        try {
          check(audio.state == AudioRecord.STATE_INITIALIZED)
          checkActive()
          audio.startRecording()
          check(audio.recordingState == AudioRecord.RECORDSTATE_RECORDING)
          val until = SystemClock.elapsedRealtime() + 60000
          update(emptyList())
          var last = ""
          while (!stopping && !cancelled && SystemClock.elapsedRealtime() < until) {
            val n = audio.read(buffer, 0, buffer.size)
            check(n > 0)
            if (recognizer.acceptWaveForm(buffer, n)) {
              append(recognizer.result)
              last = ""
              update(result.toList())
            } else {
              val partial = JSONObject(recognizer.partialResult).optString("partial")
              if (last != partial) {
                last = partial
                update(result + partial)
              }
            }
          }
        } finally {
          try {
            if (audio.recordingState == AudioRecord.RECORDSTATE_RECORDING) audio.stop()
          } finally {
            audio.release()
            buffer.fill(0)
          }
        }
        checkActive()
        append(recognizer.finalResult)
      }
    }
    return result
  }
}
