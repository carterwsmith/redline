import { NextResponse } from 'next/server';
import { readFileSync } from 'fs';
import { join } from 'path';

export async function GET() {
  try {
    const distributionsPath = join(process.cwd(), '..', 'data', 'distributions', 'risk_scores_by_position.json');
    const data = readFileSync(distributionsPath, 'utf-8');
    const jsonData = JSON.parse(data);
    
    return NextResponse.json(jsonData, {
      headers: {
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch (error) {
    console.error('Error loading distributions:', error);
    return NextResponse.json(
      { error: 'Failed to load distributions' },
      { status: 500 }
    );
  }
}
