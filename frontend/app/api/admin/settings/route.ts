import { NextRequest, NextResponse } from 'next/server';
import { getAdminSettings, updateAdminSettings, AdminSettings } from '@/lib/admin-settings';

/**
 * GET /api/admin/settings
 * Returns all admin settings
 */
export async function GET() {
  try {
    const settings = getAdminSettings();
    
    return NextResponse.json({
      success: true,
      data: settings
    });
  } catch (error) {
    console.error('[Admin Settings GET Error]', error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'SERVER_ERROR',
          message: 'Failed to fetch admin settings'
        }
      },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/admin/settings
 * Updates admin settings (owner only)
 */
export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const updates: Partial<AdminSettings> = {};

    // Validate and extract booking_min_days_ahead
    if (typeof body.booking_min_days_ahead === 'number') {
      if (body.booking_min_days_ahead < 0 || body.booking_min_days_ahead > 365) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: 'INVALID_MIN_DAYS',
              message: 'Minimum days ahead must be between 0 and 365'
            }
          },
          { status: 400 }
        );
      }
      updates.booking_min_days_ahead = body.booking_min_days_ahead;
    }

    // Validate and extract period_end_times
    if (body.period_end_times) {
      const { morning, afternoon, evening } = body.period_end_times;
      
      // Validate time format (HH:mm)
      const timeRegex = /^([0-1][0-9]|2[0-3]):[0-5][0-9]$/;
      
      if (morning && !timeRegex.test(morning)) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: 'INVALID_TIME_FORMAT',
              message: 'Morning end time must be in HH:mm format'
            }
          },
          { status: 400 }
        );
      }
      
      if (afternoon && !timeRegex.test(afternoon)) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: 'INVALID_TIME_FORMAT',
              message: 'Afternoon end time must be in HH:mm format'
            }
          },
          { status: 400 }
        );
      }
      
      if (evening && !timeRegex.test(evening)) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: 'INVALID_TIME_FORMAT',
              message: 'Evening end time must be in HH:mm format'
            }
          },
          { status: 400 }
        );
      }

      updates.period_end_times = {
        morning: morning || getAdminSettings().period_end_times.morning,
        afternoon: afternoon || getAdminSettings().period_end_times.afternoon,
        evening: evening || getAdminSettings().period_end_times.evening
      };
    }

    const updatedSettings = updateAdminSettings(updates);
    
    return NextResponse.json({
      success: true,
      data: updatedSettings
    });
  } catch (error) {
    console.error('[Admin Settings PUT Error]', error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'SERVER_ERROR',
          message: 'Failed to update admin settings'
        }
      },
      { status: 500 }
    );
  }
}
