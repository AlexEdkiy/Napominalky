package ru.napominalky.voice

import java.io.File
import java.io.InputStream
import java.net.URL
import java.security.MessageDigest
import java.util.zip.ZipFile
import javax.net.ssl.HttpsURLConnection

/** Only language packs whose exact contents were reviewed can reach the native decoder. */
internal enum class VoiceModel(val folder: String, val size: Long, val expanded: Long, val sha: String) {
  RU("vosk-model-small-ru-0.22", 46236750, 91289240,
    "961d5ff98a17f4aa6de69864d0aa71fa5bac682301d2b5d17a3f24c5c99a46d4"),
  EN("vosk-model-small-en-us-0.15", 41205931, 70898967,
    "30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498");

  fun directory(root: File) = File(root, folder)

  fun download(root: File, progress: (Int) -> Unit) {
    if (directory(root).isDirectory) return
    root.mkdirs()
    File(root, "install").deleteRecursively()
    check(root.usableSpace > size + expanded + 8_000_000) { "storage" }
    val connection = URL("https://alphacephei.com/vosk/models/$folder.zip").openConnection() as HttpsURLConnection
    try {
      connection.connectTimeout = 15000
      connection.readTimeout = 20000
      connection.instanceFollowRedirects = false
      check(connection.responseCode == 200)
      connection.inputStream.use { install(root, it, progress) }
    } finally {
      connection.disconnect()
    }
  }

  fun install(root: File, input: InputStream, progress: (Int) -> Unit) {
    val temp = File(root, "install")
    check(temp.mkdirs())
    try {
      val archive = File(temp, "pack.zip")
      val hash = MessageDigest.getInstance("SHA-256")
      val buffer = ByteArray(65536)
      var total = 0L
      archive.outputStream().use { output ->
        while (true) {
          val n = input.read(buffer)
          if (n < 0) break
          total += n
          check(total <= size)
          hash.update(buffer, 0, n)
          output.write(buffer, 0, n)
          progress((total * 100 / size).toInt())
        }
      }
      check(total == size && hash.digest().joinToString("") { "%02x".format(it) } == sha)
      val next = directory(temp)
      ZipFile(archive).use { zip ->
        var bytes = 0L
        for (entry in zip.entries()) {
          progress(100)
          if (entry.isDirectory) continue
          val out = File(temp, entry.name)
          check(out.canonicalPath.startsWith(next.canonicalPath + File.separator))
          out.parentFile!!.mkdirs()
          zip.getInputStream(entry).use { source ->
            out.outputStream().use { target -> bytes += source.copyTo(target) }
          }
        }
        check(bytes == expanded && File(next, "am/final.mdl").isFile)
      }
      progress(100)
      check(next.renameTo(directory(root)))
    } finally {
      temp.deleteRecursively()
    }
  }
}
