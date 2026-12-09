package com.jarvis.assistant.ui.hud

import android.content.Context
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

/**
 * Answers the HUD's /api requests in Kotlin, so the phone needs no backend.
 * The paths are the same ones the web build used, so the HUD is untouched.
 */
class HudBridge(private val context: Context) {

    @JavascriptInterface
    fun request(path: String, method: String, body: String?): String {
        val clean = path.substringBefore("?").trimEnd('/')
        return try {
            route(clean, method.uppercase(), body)
        } catch (error: Exception) {
            JSONObject().put("error", error.message ?: "bridge failure").toString()
        }
    }

    private fun route(path: String, method: String, body: String?): String = when {
        path == "/api/health" -> json(
            "status" to "ok",
            "native" to true,
        )

        path == "/api/voices" -> JSONObject().put("voices", JSONArray()).toString()

        path == "/api/jarvis/state" -> json(
            "memories" to JSONArray(),
            "emotion" to "neutral",
            "commands" to JSONArray(),
        )

        path == "/api/jarvis/history" -> JSONObject().put("turns", JSONArray()).toString()

        path == "/api/jarvis/memory" ->
            if (method == "POST") storeMemory(body) else JSONObject().put("memories", JSONArray()).toString()

        path.startsWith("/api/jarvis/memory/") -> json("ok" to true)

        path == "/api/jarvis/personality" -> json("personality" to "balanced")

        path.startsWith("/api/jarvis/") -> json("ok" to true, "items" to JSONArray())

        path == "/api/chat" -> json(
            "text" to "Native engine wiring in progress - the HUD now runs on the phone with no server.",
            "emotion" to "neutral",
        )

        else -> json("error" to "Unknown endpoint: " + path)
    }

    private fun storeMemory(body: String?): String {
        val value = body?.let { JSONObject(it).optString("text") }?.trim().orEmpty()
        if (value.isEmpty()) return json("error" to "text is required")
        return json("ok" to true, "text" to value)
    }

    private fun json(vararg pairs: Pair<String, Any?>): String {
        val obj = JSONObject()
        pairs.forEach { (key, value) -> obj.put(key, value ?: JSONObject.NULL) }
        return obj.toString()
    }
}
