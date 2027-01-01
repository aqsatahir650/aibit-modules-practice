import { BookingError, ERROR_CODES } from '../config/errorCodes.js';
import { BOOKING_STATUS, PAYMENT_STATUS } from '../config/statusMachine.js';
import { validatePositiveInt } from '../validation/schemas.js';
import { sha256Hex } from '../utils/tokens.js';

export function createFeatureControllers({
  repos,
  recurringService,
  packageService,
  groupService,
  waitlistService,
  paymentProvider,
  calendarSyncService,
  calendarProvider,
  realtimeEventBus = null,
  integrationEventService = null,
}) {
  return {
    recurring: {
      async createSeries(req, res, next) {
        try {
          if (!recurringService) throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Recurring bookings module is not installed.');
          const result = await recurringService.createRecurringSeries(req.bookingAuth.tenantId, req.body, {
            actorUserId: req.bookingAuth.customerId || req.bookingAuth.user?.id || null,
            actorRole: 'customer',
            customerId: req.bookingAuth.customerId,
          });
          res.status(201).json({ success: true, data: result });
        } catch (err) {
          next(err);
        }
      },
      async listMySeries(req, res, next) {
        try {
          const list = await repos.recurring.listByCustomer(req.bookingAuth.tenantId, req.bookingAuth.customerId);
          res.json({ success: true, data: list });
        } catch (err) {
          next(err);
        }
      },
      async cancelSeries(req, res, next) {
        try {
          const ruleId = validatePositiveInt(req.params.ruleId, 'ruleId');
          const rule = await repos.recurring.getRuleWithOccurrences(req.bookingAuth.tenantId, ruleId);
          if (!rule) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Recurrence series not found.');
          const isAdmin = await req.bookingAuth.hasRole(['admin', 'super_admin']);
          if (!isAdmin && rule.external_customer_id !== req.bookingAuth.customerId) {
            throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Not authorized to modify this series.');
          }
          if (!recurringService) throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Recurring bookings module is not installed.');
          const result = await recurringService.cancelSeriesScope(req.bookingAuth.tenantId, ruleId, {
            scope: req.body.scope || 'entire_series',
            occurrenceIndex: req.body.occurrenceIndex || 1,
            reason: req.body.reason || 'Series cancelled',
            authContext: {
              actorUserId: req.bookingAuth.customerId || req.bookingAuth.user?.id,
              actorRole: isAdmin ? 'admin' : 'customer',
            },
          });
          res.json({ success: true, data: result });
        } catch (err) {
          next(err);
        }
      },
    },

    packages: {
      async listAvailable(req, res, next) {
        try {
          const pkgs = await repos.packages.listPackages(req.bookingAuth.tenantId, { activeOnly: true });
          res.json({ success: true, data: pkgs });
        } catch (err) {
          next(err);
        }
      },
      async listMyPackages(req, res, next) {
        try {
          const pkgs = await repos.packages.listCustomerPackages(req.bookingAuth.tenantId, req.bookingAuth.customerId);
          res.json({ success: true, data: pkgs });
        } catch (err) {
          next(err);
        }
      },
      async purchase(req, res, next) {
        try {
          if (!packageService) throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Packages module is not installed.');
          const cp = await packageService.purchasePackage(req.bookingAuth.tenantId, {
            packageId: validatePositiveInt(req.body.packageId, 'packageId'),
            externalCustomerId: req.bookingAuth.customerId,
          });
          res.status(201).json({ success: true, data: cp });
        } catch (err) {
          next(err);
        }
      },
    },

    groups: {
      async listSessions(req, res, next) {
        try {
          if (!groupService) throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Group bookings module is not installed.');
          const sessions = await groupService.listAvailableSessions(req.bookingAuth.tenantId, {
            branchId: req.query.branchId ? Number(req.query.branchId) : null,
            serviceId: req.query.serviceId ? Number(req.query.serviceId) : null,
          });
          res.json({ success: true, data: sessions });
        } catch (err) {
          next(err);
        }
      },
    },

    waitlist: {
      async join(req, res, next) {
        try {
          if (!waitlistService) throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Waiting list module is not installed.');
          const entry = await waitlistService.joinWaitlist(
            req.bookingAuth.tenantId,
            req.body,
            req.bookingAuth.customerId
          );
          res.status(201).json({ success: true, data: entry });
        } catch (err) {
          next(err);
        }
      },
      async listMine(req, res, next) {
        try {
          const entries = await repos.waitlist.listEntries(req.bookingAuth.tenantId, {
            externalCustomerId: req.bookingAuth.customerId,
          });
          res.json({ success: true, data: entries });
        } catch (err) {
          next(err);
        }
      },
      async claim(req, res, next) {
        try {
          if (!waitlistService) throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Waiting list module is not installed.');
          const id = validatePositiveInt(req.params.id, 'waitlistEntryId');
          const result = await waitlistService.claimWaitlistEntry(req.bookingAuth.tenantId, id, req.body.claimToken);
          res.json({ success: true, data: result });
        } catch (err) {
          next(err);
        }
      },
    },

    payments: {
      async handleCallback(req, res, next) {
        try {
          const signature =
            req.headers['stripe-signature'] ||
            req.headers['x-payment-signature'] ||
            req.body?.signature ||
            '';
          const verified = await paymentProvider.verifyCallback({
            rawBody: req.rawBody,
            body: req.body,
            signature,
          });
          if (!verified.verified) {
            throw new BookingError(400, ERROR_CODES.PAYMENT_PROVIDER_ERROR, verified.reason || 'Payment signature invalid.');
          }
          const eventId = verified.eventId || req.body?.eventId || req.body?.id || null;
          if (eventId && repos.webhookEvents?.hasProcessed) {
            const seen = await repos.webhookEvents.hasProcessed(paymentProvider.name, eventId);
            if (seen) {
              return res.json({ success: true, data: { deduplicated: true, eventId } });
            }
          }
          if (verified.status === 'ignored') {
            if (eventId && repos.webhookEvents?.recordProcessed) {
              await repos.webhookEvents.recordProcessed({
                providerName: paymentProvider.name,
                eventId,
                eventType: verified.eventType || null,
                status: 'ignored',
              });
            }
            return res.json({ success: true, data: { ignored: true, eventType: verified.eventType } });
          }

          const txn = await repos.payments.findByProviderIntent(paymentProvider.name, verified.providerIntentId);
          if (!txn) {
            throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Payment transaction not found.');
          }
          if (txn.status === 'succeeded') {
            return res.json({ success: true, data: { deduplicated: true, transactionId: txn.id } });
          }
          let updatedBooking = null;
          await repos.withTransaction(async (conn) => {
            await repos.payments.updateTransactionStatus(txn.id, verified.status, conn);
            const booking = await repos.booking.getBookingById(txn.tenant_id, txn.booking_id, conn);
            if (verified.status === 'succeeded' && booking) {
              const newPaid = Number(booking.paid_minor || 0) + Number(txn.amount_minor || 0);
              const payStatus = newPaid >= Number(booking.total_minor) ? PAYMENT_STATUS.PAID : PAYMENT_STATUS.DEPOSIT_PAID;
              await repos.booking.updateBookingPaymentStatus(txn.tenant_id, booking.id, {
                paymentStatus: payStatus,
                paidMinor: newPaid,
              }, conn);
              if (booking.status === BOOKING_STATUS.AWAITING_PAYMENT) {
                await repos.booking.updateBookingStatus(txn.tenant_id, booking.id, {
                  fromStatus: booking.status,
                  toStatus: BOOKING_STATUS.CONFIRMED,
                  actorRole: 'payment_webhook',
                  reason: 'Payment verified',
                }, conn);
              }
              updatedBooking = booking;
            }
            if (eventId && repos.webhookEvents?.recordProcessed) {
              await repos.webhookEvents.recordProcessed(
                {
                  tenantId: txn.tenant_id,
                  providerName: paymentProvider.name,
                  eventId,
                  eventType: verified.eventType || null,
                  payloadHash: sha256Hex(JSON.stringify(req.body || {})),
                  status: 'processed',
                },
                conn
              );
            }
          });
          if (verified.status === 'succeeded' && updatedBooking) {
            integrationEventService?.emit({
              tenantId: updatedBooking.tenant_id,
              branchId: updatedBooking.branch_id,
              eventName: 'payment.completed',
              entityType: 'payment',
              entityId: txn.id,
              idempotencyKey: `payment.completed:${txn.id}`,
              payload: { bookingId: updatedBooking.id, referenceCode: updatedBooking.reference_code, amountMinor: txn.amount_minor, provider: paymentProvider.name },
            }).catch(() => {});
            realtimeEventBus?.publish({
              tenantId: updatedBooking.tenant_id,
              branchId: updatedBooking.branch_id,
              customerId: updatedBooking.external_customer_id,
              event: 'payment.completed',
              audience: 'branch',
              data: { bookingId: updatedBooking.id, referenceCode: updatedBooking.reference_code },
            });
          }
          return res.json({ success: true, data: { verified: true, status: verified.status } });
        } catch (err) {
          return next(err);
        }
      },
    },

    calendar: {
      async getStatus(req, res, next) {
        try {
          const connections = await repos.calendar.listConnections(req.bookingAuth.tenantId);
          res.json({
            success: true,
            data: {
              isConfigured: Boolean(calendarProvider?.isConfigured),
              provider: calendarProvider?.name || 'google',
              syncModes: ['one_way_push'],
              connections,
            },
          });
        } catch (err) {
          next(err);
        }
      },
      async connect(req, res, next) {
        try {
          const id = await repos.calendar.saveConnection(req.bookingAuth.tenantId, {
            ...req.body,
            sync_direction: 'one_way_push',
          });
          res.status(201).json({ success: true, data: { id } });
        } catch (err) {
          next(err);
        }
      },
      async disconnect(req, res, next) {
        try {
          const id = validatePositiveInt(req.params.id, 'connectionId');
          const ok = repos.calendar.disconnectConnection
            ? await repos.calendar.disconnectConnection(req.bookingAuth.tenantId, id)
            : false;
          if (!ok) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Calendar connection not found.');
          res.json({ success: true, data: { disconnected: true, id } });
        } catch (err) {
          next(err);
        }
      },
      async syncBooking(req, res, next) {
        try {
          if (!calendarSyncService) throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Google Calendar sync module is not installed.');
          const booking = await repos.booking.getBookingById(req.bookingAuth.tenantId, Number(req.params.bookingId));
          if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
          const result = await calendarSyncService.syncBooking(booking);
          res.json({ success: true, data: result });
        } catch (err) {
          next(err);
        }
      },
    },

    favorites: {
      async listMine(req, res, next) {
        try {
          const rows = repos.favorites?.list
            ? await repos.favorites.list(req.bookingAuth.tenantId, req.bookingAuth.customerId)
            : [];
          res.json({ success: true, data: rows });
        } catch (err) {
          next(err);
        }
      },
      async add(req, res, next) {
        try {
          const targetType = req.body.targetType === 'staff' ? 'staff' : 'service';
          const targetId = validatePositiveInt(req.body.targetId, 'targetId');
          const result = await repos.favorites.add(req.bookingAuth.tenantId, req.bookingAuth.customerId, { targetType, targetId });
          res.status(201).json({ success: true, data: result });
        } catch (err) {
          next(err);
        }
      },
      async remove(req, res, next) {
        try {
          const targetType = req.params.targetType === 'staff' ? 'staff' : 'service';
          const targetId = validatePositiveInt(req.params.targetId, 'targetId');
          const removed = await repos.favorites.remove(req.bookingAuth.tenantId, req.bookingAuth.customerId, { targetType, targetId });
          res.json({ success: true, data: { removed } });
        } catch (err) {
          next(err);
        }
      },
    },

    reviews: {
      async listPublic(req, res, next) {
        try {
          const rows = repos.reviews?.listPublic
            ? await repos.reviews.listPublic(req.bookingAuth.tenantId, {
                serviceId: req.query.serviceId ? Number(req.query.serviceId) : null,
                staffId: req.query.staffId ? Number(req.query.staffId) : null,
                limit: Number(req.query.limit || 50),
              })
            : [];
          res.json({ success: true, data: rows });
        } catch (err) {
          next(err);
        }
      },
      async listMine(req, res, next) {
        try {
          const rows = repos.reviews?.listByCustomer
            ? await repos.reviews.listByCustomer(req.bookingAuth.tenantId, req.bookingAuth.customerId)
            : [];
          res.json({ success: true, data: rows });
        } catch (err) {
          next(err);
        }
      },
      async submit(req, res, next) {
        try {
          const bookingId = validatePositiveInt(req.body.bookingId, 'bookingId');
          const rating = Number(req.body.rating);
          if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
            throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Rating must be between 1 and 5.');
          }
          const booking = await repos.booking.getBookingById(req.bookingAuth.tenantId, bookingId);
          if (!booking) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
          if (String(booking.external_customer_id || '') !== String(req.bookingAuth.customerId || '')) {
            throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'You can only review your own completed bookings.');
          }
          if (booking.status !== BOOKING_STATUS.COMPLETED) {
            throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Reviews require a verified completed booking.');
          }
          const dup = await repos.reviews.findByBookingAndCustomer(req.bookingAuth.tenantId, bookingId, req.bookingAuth.customerId);
          if (dup) {
            throw new BookingError(409, ERROR_CODES.CONFLICT, 'You have already submitted a review for this booking.');
          }
          const firstItem = (booking.items || [])[0] || {};
          const created = await repos.reviews.create(req.bookingAuth.tenantId, {
            branch_id: booking.branch_id,
            booking_id: booking.id,
            service_id: req.body.serviceId ? Number(req.body.serviceId) : firstItem.service_id || null,
            staff_id: req.body.staffId ? Number(req.body.staffId) : firstItem.staff_id || null,
            external_customer_id: req.bookingAuth.customerId,
            customer_name: `${booking.customer_first_name || ''} ${booking.customer_last_name || ''}`.trim() || 'Customer',
            rating: Math.round(rating),
            comment: req.body.comment ? String(req.body.comment).trim().slice(0, 2000) : null,
            status: 'published',
          });
          res.status(201).json({ success: true, data: created });
        } catch (err) {
          next(err);
        }
      },
    },

    realtime: {
      async stream(req, res, next) {
        try {
          if (!realtimeEventBus) {
            return res.status(503).json({ success: false, error: { message: 'Realtime stream unavailable.' } });
          }
          const ctx = req.bookingAuth;
          const isAdmin = (await ctx.hasPermission('booking:admin')) || (await ctx.hasRole(['super_admin', 'admin', 'branch_manager']));
          const isStaff = !isAdmin && ((await ctx.hasPermission('booking:staff')) || (await ctx.hasRole(['staff', 'receptionist'])));
          const scope = isAdmin ? 'admin' : isStaff ? 'staff' : 'customer';
          realtimeEventBus.subscribe(req, res, {
            tenantId: ctx.tenantId,
            scope,
            userId: ctx.staffExternalId || ctx.user?.id || null,
            customerId: ctx.customerId,
            branchIds: Array.isArray(ctx.user?.branchIds) ? ctx.user.branchIds : null,
          });
        } catch (err) {
          next(err);
        }
      },
    },
  };
}
