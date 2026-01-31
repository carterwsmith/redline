import { NextRequest, NextResponse } from 'next/server';

interface RequestBody {
  prompt: string;
  tools?: Array<{
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  }>;
  toolData?: Record<string, unknown>;
}

interface FunctionCall {
  name: string;
  args: Record<string, unknown>;
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
        functionCall?: FunctionCall;
      }>;
    };
  }>;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as RequestBody;
    const { prompt, tools, toolData } = body;

    if (!prompt) {
      return NextResponse.json(
        { error: 'Prompt is required' },
        { status: 400 }
      );
    }

    const apiKey = process.env.GOOGLE_GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'Google Gemini API key not configured' },
        { status: 500 }
      );
    }

    // Build request body with optional tools
    const requestBody: {
      contents: Array<{
        parts: Array<{
          text: string;
        }>;
      }>;
      tools?: Array<{
        functionDeclarations: Array<{
          name: string;
          description: string;
          parameters: Record<string, unknown>;
        }>;
      }>;
    } = {
      contents: [
        {
          parts: [
            {
              text: prompt,
            },
          ],
        },
      ],
    };

    if (tools && tools.length > 0) {
      requestBody.tools = [
        {
          functionDeclarations: tools,
        },
      ];
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Gemini API error:', errorText);
      return NextResponse.json(
        { error: 'Failed to generate response from Gemini API' },
        { status: response.status }
      );
    }

    const data = await response.json() as GeminiResponse;
    const firstPart = data.candidates?.[0]?.content?.parts?.[0];

    // Check if there's a function call
    if (firstPart?.functionCall) {
      const functionCall = firstPart.functionCall;
      
      // Execute the function based on toolData
      if (functionCall.name === 'getPlayerRiskFactors' && toolData) {
        const playerName = functionCall.args.playerName as string;
        const playerRiskFactors = toolData.playerRiskFactors as Record<string, unknown>;
        const playerData = playerRiskFactors?.[playerName];
        
        if (playerData) {
          // Make a second call with the function response
          const followUpResponse = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                contents: [
                  {
                    parts: [
                      {
                        text: prompt,
                      },
                    ],
                  },
                  {
                    parts: [
                      {
                        functionCall: functionCall,
                      },
                    ],
                  },
                  {
                    parts: [
                      {
                        functionResponse: {
                          name: functionCall.name,
                          response: {
                            content: playerData,
                          },
                        },
                      },
                    ],
                  },
                ],
                tools: requestBody.tools,
              }),
            }
          );

          if (!followUpResponse.ok) {
            const errorText = await followUpResponse.text();
            console.error('Gemini API follow-up error:', errorText);
            return NextResponse.json(
              { error: 'Failed to generate follow-up response from Gemini API' },
              { status: followUpResponse.status }
            );
          }

          const followUpData = await followUpResponse.json() as GeminiResponse;
          const followUpText =
            followUpData.candidates?.[0]?.content?.parts?.[0]?.text || 'No response generated';

          return NextResponse.json({ text: followUpText });
        } else {
          // Player not found
          const followUpResponse = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                contents: [
                  {
                    parts: [
                      {
                        text: prompt,
                      },
                    ],
                  },
                  {
                    parts: [
                      {
                        functionCall: functionCall,
                      },
                    ],
                  },
                  {
                    parts: [
                      {
                        functionResponse: {
                          name: functionCall.name,
                          response: {
                            content: { error: `Player "${playerName}" not found in the current play` },
                          },
                        },
                      },
                    ],
                  },
                ],
                tools: requestBody.tools,
              }),
            }
          );

          if (!followUpResponse.ok) {
            const errorText = await followUpResponse.text();
            console.error('Gemini API follow-up error:', errorText);
            return NextResponse.json(
              { error: 'Failed to generate follow-up response from Gemini API' },
              { status: followUpResponse.status }
            );
          }

          const followUpData = await followUpResponse.json() as GeminiResponse;
          const followUpText =
            followUpData.candidates?.[0]?.content?.parts?.[0]?.text || 'No response generated';

          return NextResponse.json({ text: followUpText });
        }
      } else if (functionCall.name === 'getPlayersByPositionOrSide' && toolData) {
        const position = functionCall.args.position as string | undefined;
        const sideOfBall = functionCall.args.sideOfBall as string | undefined;
        const playersData = toolData.playersData as Array<{ name: string; position: string; sideOfBall: string }>;
        
        let filteredPlayers = playersData;
        
        if (position) {
          const posLower = position.toLowerCase();
          
          // Handle position groups
          if (posLower === 'secondary' || posLower === 'defensive backs') {
            const secondaryPositions = ['SS', 'CB', 'S', 'FS', 'DB'];
            filteredPlayers = filteredPlayers.filter(p => 
              secondaryPositions.includes(p.position.toUpperCase())
            );
          } else if (posLower === 'linebackers' || posLower === 'linebacker') {
            const linebackerPositions = ['LB', 'ILB', 'OLB', 'MLB'];
            filteredPlayers = filteredPlayers.filter(p => 
              linebackerPositions.includes(p.position.toUpperCase())
            );
          } else if (posLower === 'skill players' || posLower === 'skill position') {
            const skillPositions = ['RB', 'FB', 'WR', 'TE'];
            filteredPlayers = filteredPlayers.filter(p => 
              skillPositions.includes(p.position.toUpperCase())
            );
          } else {
            // Exact position match
            filteredPlayers = filteredPlayers.filter(p => 
              p.position.toUpperCase() === position.toUpperCase()
            );
          }
        }
        
        if (sideOfBall) {
          filteredPlayers = filteredPlayers.filter(p => 
            p.sideOfBall.toLowerCase() === sideOfBall.toLowerCase()
          );
        }
        
        // Make a second call with the function response
        const followUpResponse = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: prompt,
                    },
                  ],
                },
                {
                  parts: [
                    {
                      functionCall: functionCall,
                    },
                  ],
                },
                {
                  parts: [
                    {
                      functionResponse: {
                        name: functionCall.name,
                        response: {
                          content: {
                            players: filteredPlayers,
                            count: filteredPlayers.length,
                          },
                        },
                      },
                    },
                  ],
                },
              ],
              tools: requestBody.tools,
            }),
          }
        );

        if (!followUpResponse.ok) {
          const errorText = await followUpResponse.text();
          console.error('Gemini API follow-up error:', errorText);
          return NextResponse.json(
            { error: 'Failed to generate follow-up response from Gemini API' },
            { status: followUpResponse.status }
          );
        }

        const followUpData = await followUpResponse.json() as GeminiResponse;
        const followUpText =
          followUpData.candidates?.[0]?.content?.parts?.[0]?.text || 'No response generated';

        return NextResponse.json({ text: followUpText });
      }
    }

    // No function call, just return the text
    const generatedText = firstPart?.text || 'No response generated';
    return NextResponse.json({ text: generatedText });
  } catch (error) {
    console.error('Error calling Gemini API:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
