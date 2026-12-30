import { NextRequest, NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@/lib/supabase/route-handler';
import { cookies } from 'next/headers';
import { Database } from '@/types/database';
import { verifyUser, authUnavailableResponse } from '@/lib/supabase/verified-user';

export async function GET(request: NextRequest) {
  try {
    const supabase = await createRouteHandlerClient({ cookies });
    const { user: authUser, unavailable: authUnavailable } = await verifyUser(supabase);
    if (authUnavailable) return authUnavailableResponse();

    if (!authUser) {
      return NextResponse.json({
        authenticated: false,
        user: null
      }, { status: 200 });
    }

    return NextResponse.json({
      authenticated: true,
      user: {
        id: authUser.id,
        email: authUser.email
      }
    });

  } catch (error: any) {
    console.error('Error checking session:', error);
    return NextResponse.json({
      authenticated: false,
      user: null,
      error: error?.message || 'Unknown error'
    }, { status: 500 });
  }
}
