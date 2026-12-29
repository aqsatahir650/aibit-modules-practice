import type { Knex } from "knex";
import { EventBus } from "./events/bus.js";
import { AppointmentService } from "./modules/appointments/appointment.service.js";
import { AuthService } from "./modules/auth/auth.service.js";
import { CartService } from "./modules/cart/cart.service.js";
import { CatalogService } from "./modules/catalog/catalog.service.js";
import { AppointmentMailer } from "./modules/mail/appointment-mailer.js";
import { MailService } from "./modules/mail/mail.service.js";
import { NotificationService } from "./modules/notifications/notification.service.js";
import { PaymentService } from "./modules/payments/payment.service.js";
import { OutstandingFeesService } from "./modules/payments/outstanding-fees.js";
import { MainBookingService } from "./modules/appointments/main-booking.service.js";
import { PlatformService } from "./modules/platform/platform.service.js";
import { ReferenceService } from "./modules/shared/reference.service.js";
import { CampaignService } from "./modules/campaigns/campaign.service.js";
import { SolutionService } from "./modules/solution/solution.service.js";
import { LocalStorage } from "./storage/local-storage.js";

export function createContainer(db: Knex) {
  const events = new EventBus();
  const references = new ReferenceService(db);
  const notifications = new NotificationService(db, events);
  const mainBookings = new MainBookingService(db, references);
  const payments = new PaymentService(db, references, mainBookings);
  const outstandingFees = new OutstandingFeesService(db);
  const mail = new MailService();
  const appointmentMailer = new AppointmentMailer(db, mail);
  const campaigns = new CampaignService(db, mail, notifications);
  const appointments = new AppointmentService(
    db,
    references,
    payments,
    notifications,
    appointmentMailer,
    outstandingFees,
    mainBookings,
  );
  return {
    db,
    events,
    references,
    notifications,
    payments,
    outstandingFees,
    mainBookings,
    mail,
    appointmentMailer,
    campaigns,
    auth: new AuthService(db, references, mail),
    appointments,
    cart: new CartService(db, appointments),
    catalog: new CatalogService(db, references, events),
    platform: new PlatformService(db, references, notifications, events),
    solution: new SolutionService(db),
    storage: new LocalStorage(),
  };
}

export type Container = ReturnType<typeof createContainer>;
