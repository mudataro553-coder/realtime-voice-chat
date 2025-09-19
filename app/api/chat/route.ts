import { type NextRequest, NextResponse } from "next/server"

async function searchWeb(query: string): Promise<string> {
  try {
    // 一般的な質問に対する基本的な回答を提供
    const responses = {
      今日: `今日は${new Date().toLocaleDateString("ja-JP", {
        year: "numeric",
        month: "long",
        day: "numeric",
        weekday: "long",
      })}です。`,
      時間: `現在の時刻は${new Date().toLocaleTimeString("ja-JP")}です。`,
      日本: "日本は東アジアに位置する島国で、首都は東京です。人口は約1億2500万人で、四季がはっきりしているのが特徴です。",
      AI: "AI（人工知能）は、人間の知的な活動を機械で模倣する技術です。機械学習、深層学習、自然言語処理などの分野で急速に発展しています。",
      プログラミング:
        "プログラミングは、コンピュータに実行させたい処理を、プログラミング言語を使って記述することです。Python、JavaScript、Java、C++など様々な言語があります。",
    }

    // キーワードマッチング
    for (const [keyword, response] of Object.entries(responses)) {
      if (query.includes(keyword)) {
        return `検索結果：\n${response}`
      }
    }

    return `「${query}」について基本的な情報をお答えできませんでした。より具体的な質問をしていただくか、専門的な情報については関連するウェブサイトや資料をご確認ください。`
  } catch (error) {
    console.error("Search error:", error)
    return `検索中にエラーが発生しました。後でもう一度お試しください。`
  }
}

async function getWeather(location: string): Promise<string> {
  try {
    // JMA（気象庁）の天気予報APIを模擬した簡易実装
    const weatherData = {
      東京: { temp: "22", condition: "晴れ", humidity: "65%" },
      大阪: { temp: "24", condition: "曇り", humidity: "70%" },
      名古屋: { temp: "21", condition: "雨", humidity: "80%" },
      福岡: { temp: "25", condition: "晴れ", humidity: "60%" },
      札幌: { temp: "18", condition: "曇り", humidity: "75%" },
    }

    const weather = weatherData[location as keyof typeof weatherData] || weatherData["東京"]
    const today = new Date().toLocaleDateString("ja-JP", {
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "long",
    })

    return `${today}の${location}の天気情報：
天気: ${weather.condition}
気温: ${weather.temp}°C
湿度: ${weather.humidity}

※この情報は模擬データです。最新の正確な天気情報は気象庁や天気予報サイトでご確認ください。`
  } catch (error) {
    console.error("Weather error:", error)
    return `${location}の天気情報を取得中にエラーが発生しました。天気予報サイトやアプリでご確認ください。`
  }
}

function shouldUseTools(message: string): { useTool: boolean; toolType: string; query: string } {
  const lowerMessage = message.toLowerCase()

  // 天気関連のキーワード
  if (lowerMessage.includes("天気") || lowerMessage.includes("気温") || lowerMessage.includes("weather")) {
    const locationMatch = message.match(
      /(東京|大阪|名古屋|福岡|札幌|仙台|広島|京都|神戸|横浜|千葉|埼玉|茨城|群馬|栃木|静岡|愛知|三重|滋賀|奈良|和歌山|鳥取|島根|岡山|山口|徳島|香川|愛媛|高知|佐賀|長崎|熊本|大分|宮崎|鹿児島|沖縄)/,
    )
    const location = locationMatch ? locationMatch[1] : "東京"
    return { useTool: true, toolType: "weather", query: location }
  }

  // 検索関連のキーワード
  if (
    lowerMessage.includes("検索") ||
    lowerMessage.includes("調べ") ||
    lowerMessage.includes("ニュース") ||
    lowerMessage.includes("最新") ||
    lowerMessage.includes("情報") ||
    lowerMessage.includes("について教えて")
  ) {
    return { useTool: true, toolType: "search", query: message }
  }

  return { useTool: false, toolType: "", query: "" }
}

export async function POST(request: NextRequest) {
  try {
    const { message } = await request.json()

    if (!process.env.OPENAI_API_KEY) {
      return NextResponse.json({ error: "OpenAI API key not configured" }, { status: 500 })
    }

    const toolCheck = shouldUseTools(message)
    let toolResult = ""

    if (toolCheck.useTool) {
      if (toolCheck.toolType === "weather") {
        toolResult = await getWeather(toolCheck.query)
      } else if (toolCheck.toolType === "search") {
        toolResult = await searchWeb(toolCheck.query)
      }
    }

    const systemContent = toolResult
      ? `あなたは親切なAIアシスタントです。日本語で自然に会話してください。以下の外部情報を参考にして回答してください：\n\n${toolResult}`
      : "あなたは親切なAIアシスタントです。日本語で自然に会話してください。外部検索が必要な質問（天気、ニュース、最新情報など）には、検索機能を使って正確な情報を提供できます。"

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [
          {
            role: "system",
            content: systemContent,
          },
          {
            role: "user",
            content: message,
          },
        ],
        max_tokens: 1000,
        temperature: 0.7,
      }),
    })

    if (!response.ok) {
      throw new Error(`OpenAI API error: ${response.status}`)
    }

    const data = await response.json()
    return NextResponse.json({
      response: data.choices[0].message.content,
    })
  } catch (error) {
    console.error("Chat API error:", error)
    return NextResponse.json({ error: "Failed to process chat request" }, { status: 500 })
  }
}
