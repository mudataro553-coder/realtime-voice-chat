"use client"

import { useState, useRef, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Mic, MicOff, Volume2, VolumeX, Send, Speaker } from "lucide-react"

type ConnectionStatus = "disconnected" | "connecting" | "connected"

export default function RealtimeVoiceChat() {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("disconnected")
  const [isRecording, setIsRecording] = useState(false)
  const [conversation, setConversation] = useState<Array<{ role: "user" | "assistant"; content: string }>>([])
  const [textInput, setTextInput] = useState("")
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [speechEnabled, setSpeechEnabled] = useState(true)
  const [isProcessing, setIsProcessing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [speechSpeed, setSpeechSpeed] = useState(1.0)

  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const speechSynthesisRef = useRef<SpeechSynthesisUtterance | null>(null)

  const dismissError = useCallback(() => {
    setError(null)
  }, [])

  const speakText = useCallback(
    (text: string) => {
      if (!speechEnabled || !("speechSynthesis" in window)) return

      window.speechSynthesis.cancel()

      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = "ja-JP"
      utterance.rate = 0.8 * speechSpeed
      utterance.pitch = 1.1
      utterance.volume = 0.9

      const voices = window.speechSynthesis.getVoices()
      const japaneseVoice =
        voices.find((voice) => voice.lang.includes("ja") && voice.name.includes("Google")) ||
        voices.find((voice) => voice.lang.includes("ja"))

      if (japaneseVoice) {
        utterance.voice = japaneseVoice
      }

      utterance.onstart = () => setIsSpeaking(true)
      utterance.onend = () => setIsSpeaking(false)
      utterance.onerror = () => setIsSpeaking(false)

      speechSynthesisRef.current = utterance
      window.speechSynthesis.speak(utterance)
    },
    [speechEnabled, speechSpeed],
  )

  const speakTextWithOpenAI = useCallback(
    async (text: string) => {
      if (!speechEnabled) return

      try {
        setIsSpeaking(true)
        const response = await fetch("/api/speech", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ text, speed: speechSpeed }),
        })

        if (!response.ok) {
          console.warn("OpenAI TTS failed, falling back to browser speech synthesis")
          speakText(text)
          return
        }

        const audioBlob = await response.blob()
        const audioUrl = URL.createObjectURL(audioBlob)
        const audio = new Audio(audioUrl)

        audio.volume = 0.9
        audio.preload = "auto"

        audio.onended = () => {
          setIsSpeaking(false)
          URL.revokeObjectURL(audioUrl)
        }

        audio.onerror = () => {
          setIsSpeaking(false)
          URL.revokeObjectURL(audioUrl)
          console.warn("Audio playback failed, falling back to browser speech synthesis")
          speakText(text)
        }

        try {
          await audio.play()
        } catch (playError) {
          console.warn("Audio play failed, falling back to browser speech synthesis:", playError)
          setIsSpeaking(false)
          URL.revokeObjectURL(audioUrl)
          speakText(text)
        }
      } catch (error) {
        console.warn("Failed to play OpenAI TTS, falling back to browser speech synthesis:", error)
        setIsSpeaking(false)
        speakText(text)
      }
    },
    [speechEnabled, speakText, speechSpeed],
  )

  const stopSpeech = useCallback(() => {
    window.speechSynthesis.cancel()
    setIsSpeaking(false)
  }, [])

  const sendTextMessage = useCallback(async () => {
    if (!textInput.trim() || isProcessing) return

    const userMessage = textInput.trim()
    setTextInput("")
    setIsProcessing(true)
    setError(null)

    setConversation((prev) => [...prev, { role: "user", content: userMessage }])

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message: userMessage }),
      })

      if (!response.ok) {
        throw new Error("Failed to get AI response")
      }

      const data = await response.json()
      const aiResponse = data.response

      setConversation((prev) => [...prev, { role: "assistant", content: aiResponse }])

      if (speechEnabled) {
        await speakTextWithOpenAI(aiResponse)
      }
    } catch (error) {
      console.error("Failed to send message:", error)
      setConversation((prev) => [...prev, { role: "assistant", content: "申し訳ございません。エラーが発生しました。" }])
    } finally {
      setIsProcessing(false)
    }
  }, [textInput, isProcessing, speechEnabled, speakTextWithOpenAI])

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mediaRecorder = new MediaRecorder(stream)
      mediaRecorderRef.current = mediaRecorder
      audioChunksRef.current = []

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data)
        }
      }

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: "audio/wav" })
        await transcribeAudio(audioBlob)

        stream.getTracks().forEach((track) => track.stop())
      }

      mediaRecorder.start()
      setIsRecording(true)
      setConnectionStatus("connected")
    } catch (error) {
      console.error("Failed to start recording:", error)
      setConnectionStatus("disconnected")
    }
  }, [])

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop()
      setIsRecording(false)
      setIsProcessing(true)
    }
  }, [isRecording])

  const transcribeAudio = useCallback(
    async (audioBlob: Blob) => {
      try {
        const formData = new FormData()
        formData.append("audio", audioBlob, "recording.wav")

        const response = await fetch("/api/transcribe", {
          method: "POST",
          body: formData,
        })

        if (!response.ok) {
          throw new Error("Failed to transcribe audio")
        }

        const data = await response.json()
        const transcript = data.transcript

        if (transcript) {
          setConversation((prev) => [...prev, { role: "user", content: transcript }])

          const chatResponse = await fetch("/api/chat", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ message: transcript }),
          })

          if (chatResponse.ok) {
            const chatData = await chatResponse.json()
            const aiResponse = chatData.response

            setConversation((prev) => [...prev, { role: "assistant", content: aiResponse }])

            if (speechEnabled) {
              await speakTextWithOpenAI(aiResponse)
            }
          }
        }
      } catch (error) {
        console.error("Failed to transcribe audio:", error)
        setConversation((prev) => [...prev, { role: "assistant", content: "音声の認識に失敗しました。" }])
      } finally {
        setIsProcessing(false)
      }
    },
    [speechEnabled, speakTextWithOpenAI],
  )

  const startConversation = useCallback(() => {
    setConnectionStatus("connecting")
    setConversation([])
    setTimeout(() => {
      setConnectionStatus("connected")
    }, 500)
  }, [])

  const stopConversation = useCallback(() => {
    if (isRecording) {
      stopRecording()
    }
    stopSpeech()
    setConnectionStatus("disconnected")
    setIsRecording(false)
    setConversation([])
    setIsProcessing(false)
  }, [isRecording, stopRecording, stopSpeech])

  const toggleRecording = useCallback(() => {
    if (isRecording) {
      stopRecording()
    } else {
      startRecording()
    }
  }, [isRecording, startRecording, stopRecording])

  const getStatusColor = (status: ConnectionStatus) => {
    switch (status) {
      case "connected":
        return "bg-green-500"
      case "connecting":
        return "bg-yellow-500"
      default:
        return "bg-red-500"
    }
  }

  const getStatusText = (status: ConnectionStatus) => {
    switch (status) {
      case "connected":
        return "接続中"
      case "connecting":
        return "接続中..."
      default:
        return "未接続"
    }
  }

  return (
    <div className="min-h-screen bg-background p-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-3">
              <Volume2 className="h-6 w-6" />
              AI音声・テキスト会話
            </CardTitle>
            <CardDescription>
              OpenAI APIを使ってAIと音声またはテキストで安全に会話できます（外部検索機能付き）
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-4">
              <Badge variant="outline" className="flex items-center gap-2">
                <div className={`w-2 h-2 rounded-full ${getStatusColor(connectionStatus)}`} />
                {getStatusText(connectionStatus)}
              </Badge>

              {connectionStatus === "connected" && (
                <Badge variant={isRecording ? "default" : "secondary"} className="flex items-center gap-2">
                  {isRecording ? <Mic className="h-3 w-3" /> : <MicOff className="h-3 w-3" />}
                  {isRecording ? "録音中" : "録音停止中"}
                </Badge>
              )}

              {isProcessing && (
                <Badge variant="outline" className="flex items-center gap-2">
                  処理中...
                </Badge>
              )}

              {isSpeaking && (
                <Badge variant="default" className="flex items-center gap-2">
                  <Speaker className="h-3 w-3" />
                  読み上げ中
                </Badge>
              )}
            </div>

            <div className="flex gap-3">
              {connectionStatus === "disconnected" ? (
                <Button onClick={startConversation} className="flex items-center gap-2">
                  <Volume2 className="h-4 w-4" />
                  会話を開始
                </Button>
              ) : (
                <>
                  <Button
                    onClick={toggleRecording}
                    variant={isRecording ? "destructive" : "default"}
                    disabled={connectionStatus !== "connected" || isProcessing}
                    className="flex items-center gap-2"
                  >
                    {isRecording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                    {isRecording ? "録音停止" : "録音開始"}
                  </Button>

                  <Button
                    onClick={() => setSpeechEnabled(!speechEnabled)}
                    variant={speechEnabled ? "default" : "outline"}
                    className="flex items-center gap-2"
                  >
                    <Speaker className="h-4 w-4" />
                    {speechEnabled ? "読み上げON" : "読み上げOFF"}
                  </Button>

                  {isSpeaking && (
                    <Button onClick={stopSpeech} variant="outline" className="flex items-center gap-2 bg-transparent">
                      <VolumeX className="h-4 w-4" />
                      読み上げ停止
                    </Button>
                  )}

                  <Button
                    onClick={stopConversation}
                    variant="outline"
                    className="flex items-center gap-2 bg-transparent"
                  >
                    <VolumeX className="h-4 w-4" />
                    会話を終了
                  </Button>
                </>
              )}
            </div>

            <div className="flex gap-2 pt-2 border-t">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">音声速度:</div>
              <Button
                onClick={() => setSpeechSpeed(0.5)}
                variant={speechSpeed === 0.5 ? "default" : "outline"}
                size="sm"
                className="text-xs"
              >
                0.5倍速
              </Button>
              <Button
                onClick={() => setSpeechSpeed(1.0)}
                variant={speechSpeed === 1.0 ? "default" : "outline"}
                size="sm"
                className="text-xs"
              >
                等倍速
              </Button>
              <Button
                onClick={() => setSpeechSpeed(1.5)}
                variant={speechSpeed === 1.5 ? "default" : "outline"}
                size="sm"
                className="text-xs"
              >
                1.5倍速
              </Button>
              <Badge variant="secondary" className="text-xs">
                現在: {speechSpeed}倍速
              </Badge>
            </div>

            <div className="flex gap-2 pt-4 border-t">
              <Input
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="メッセージを入力してください..."
                className="flex-1"
                disabled={isProcessing}
              />
              <Button
                onClick={sendTextMessage}
                disabled={!textInput.trim() || isProcessing}
                size="icon"
                className="shrink-0"
              >
                <Send className="h-4 w-4" />
              </Button>
            </div>
          </CardContent>
        </Card>

        {conversation.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>会話履歴</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4 max-h-96 overflow-y-auto">
                {conversation.map((message, index) => (
                  <div
                    key={index}
                    className={`p-3 rounded-lg ${
                      message.role === "user" ? "bg-primary text-primary-foreground ml-8" : "bg-muted mr-8"
                    }`}
                  >
                    <div className="text-sm font-medium mb-1 flex items-center gap-2">
                      {message.role === "user" ? "あなた" : "AI"}
                      {message.role === "assistant" && speechEnabled && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => speakTextWithOpenAI(message.content)}
                          className="h-6 w-6 p-0"
                          disabled={isSpeaking}
                        >
                          <Speaker className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                    <div>{message.content}</div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>使い方</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>1. 「会話を開始」ボタンを押してAIとの接続を開始します</p>
            <p>2. 音声で会話する場合：「録音開始」→話す→「録音停止」でAIが応答します</p>
            <p>3. テキストで会話する場合：下部の入力欄にメッセージを入力してEnterキーまたは送信ボタンを押します</p>
            <p>4. 「読み上げON/OFF」ボタンでAI返答の音声読み上げを制御できます</p>
            <p>5. 音声速度ボタン（0.5倍速・等倍速・1.5倍速）で読み上げ速度を調整できます</p>
            <p>6. 会話履歴のAI返答にあるスピーカーボタンで個別に読み上げもできます</p>
            <p>7. 「会話を終了」ボタンで会話を終了できます</p>
            <p className="text-blue-600 dark:text-blue-400">
              ✓ 外部検索：「東京の天気を教えて」「最新のニュースは？」などの質問で外部情報を検索できます
            </p>
            <p className="text-green-600 dark:text-green-400">
              ✓ セキュア：APIキーはサーバーサイドで安全に管理されています
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
