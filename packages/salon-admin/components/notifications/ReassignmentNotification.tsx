'use client';

import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Calendar, Clock, User, AlertCircle } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface ReassignmentNotificationProps {
  notification: {
    id: string;
    title: string;
    message: string;
    related_id: string; // appointment_id
    created_at: string;
  };
  onActionComplete?: () => void;
}

export function ReassignmentNotification({ notification, onActionComplete }: ReassignmentNotificationProps) {
  const [loading, setLoading] = useState(false);
  const [processed, setProcessed] = useState(false);
  const { toast } = useToast();

  const handleAction = async (action: 'acknowledge' | 'reject') => {
    setLoading(true);
    try {
      const response = await fetch('/api/notifications/reassignment-response', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          appointmentId: notification.related_id,
          action
        })
      });

      const result = await response.json();

      if (response.ok && result.success) {
        setProcessed(true);
        
        if (action === 'acknowledge') {
          toast({
            title: 'Acknowledged',
            description: `Your appointment with ${result.appointment.professional_name} is confirmed`,
            variant: 'default'
          });
        } else {
          toast({
            title: 'Appointment Cancelled',
            description: 'Your appointment has been cancelled. The admin has been notified.',
            variant: 'default'
          });
        }

        // Notify parent to refresh notifications
        if (onActionComplete) {
          onActionComplete();
        }
      } else {
        toast({
          title: 'Error',
          description: result.error || 'Failed to process your request',
          variant: 'destructive'
        });
      }
    } catch (error) {
      toast({
        title: 'Error',
        description: 'Failed to connect to server. Please try again.',
        variant: 'destructive'
      });
    } finally {
      setLoading(false);
    }
  };

  if (processed) {
    return null; // Hide notification after processing
  }

  return (
    <Card className="border-l-4 border-l-[var(--admin-blue)] bg-[var(--admin-blue-soft)]">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-5 w-5 text-[var(--admin-blue)]" />
            <CardTitle className="text-base font-semibold text-[var(--admin-navy)]">
              {notification.title}
            </CardTitle>
          </div>
          <Badge variant="outline" className="bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] border-[var(--admin-border)]">
            Professional Changed
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-slate-700 dark:text-slate-300">
          {notification.message}
        </p>

        <div className="flex flex-col sm:flex-row gap-2">
          <Button
            onClick={() => handleAction('acknowledge')}
            disabled={loading}
            className="flex-1 bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
          >
            {loading ? 'Processing...' : 'OK, Got It'}
          </Button>
          <Button
            onClick={() => handleAction('reject')}
            disabled={loading}
            variant="outline"
            className="flex-1 border-red-300 text-red-600 hover:bg-red-50 hover:text-red-700"
          >
            {loading ? 'Processing...' : 'Cancel Appointment'}
          </Button>
        </div>

        <p className="text-xs text-slate-500 italic">
          Your appointment professional has been changed. Click "OK" to acknowledge or "Cancel" if this doesn't work for you.
        </p>
      </CardContent>
    </Card>
  );
}

// Example usage in a notifications list component:
export function NotificationsList() {
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Fetch notifications
  const fetchNotifications = async () => {
    setLoading(false);
  };

  // Refresh notifications after action
  const handleActionComplete = () => {
    fetchNotifications();
  };

  if (loading) {
    return <div>Loading notifications...</div>;
  }

  if (notifications.length === 0) {
    return <div>No pending notifications</div>;
  }

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Pending Actions</h2>
      {notifications.map((notification) => (
        <ReassignmentNotification
          key={notification.id}
          notification={notification}
          onActionComplete={handleActionComplete}
        />
      ))}
    </div>
  );
}

