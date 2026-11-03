import { NextResponse } from 'next/server';
import { getServerDateInfo } from '@/lib/server-date';

/**
 * GET /api/server-date
 * Returns current server date and time in Africa/Addis_Ababa timezone
 * Used by frontend to synchronize with server time
 */
export async function GET() {
  try {
    const dateInfo = getServerDateInfo();
    
    return NextResponse.json({
      success: true,
      data: dateInfo
    });
  } catch (error) {
    console.error('[Server Date API Error]', error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'SERVER_ERROR',
          message: 'Failed to get server date'
        }
      },
      { status: 500 }
    );
  }
}
