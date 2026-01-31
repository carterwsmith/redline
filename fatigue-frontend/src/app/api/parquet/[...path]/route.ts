import { NextRequest, NextResponse } from 'next/server';
import { getCloudflareContext } from '@opennextjs/cloudflare';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  try {
    const context = getCloudflareContext();
    const r2 = context?.env?.PARQUET_DATA;

    if (!r2) {
      return NextResponse.json(
        { error: 'R2 binding not available' },
        { status: 500 }
      );
    }

    const { path } = await params;
    const key = path.join('/');
    const object = await r2.get(key);

    if (!object) {
      return NextResponse.json({ error: 'File not found' }, { status: 404 });
    }

    const headers = new Headers();
    headers.set('Content-Type', 'application/octet-stream');
    headers.set('Content-Length', object.size.toString());
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');

    if (object.etag) {
      headers.set('ETag', object.etag);
    }

    return new NextResponse(object.body, { headers });
  } catch (error) {
    console.error('Error serving parquet file:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
