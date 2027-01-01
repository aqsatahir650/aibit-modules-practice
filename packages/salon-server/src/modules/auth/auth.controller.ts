import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { created, ok } from "../../common/http/response.js";
import { errors } from "../../common/errors/app-error.js";
import { newPasswordSchema } from "../../common/validation-rules.js";
import { AUDIENCES } from "../../config/constants.js";
import type { AuthService } from "./auth.service.js";

const audienceSchema = z.enum(AUDIENCES);

const registerSchema = z.object({
  email: z.string().email(),
  password: newPasswordSchema,
  firstName: z.string().min(1),
  lastName: z.string().optional(),
  mobile: z.string().min(1, { message: "Mobile number is required" }),
  countryCode: z.string().optional(),
  dateOfBirth: z.string().optional(),
  gender: z.string().optional(),
  preferredSalonId: z.string().uuid().optional(),
  audience: audienceSchema.default("customer_web"),
});

const loginSchema = z.object({
  email: z.string().email(),
  // Login accepts existing shorter passwords — policy applies only to new/changed ones.
  password: z.string().min(1),
  audience: audienceSchema,
});

export class AuthController {
  constructor(private readonly service: AuthService) {}

  emailPolicy = async (_request: FastifyRequest, reply: FastifyReply) => {
    return ok(reply, await this.service.getEmailPolicy());
  };

  register = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = registerSchema.parse(request.body);
    return created(reply, await this.service.registerCustomer(body));
  };

  verifyEmail = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = z
      .object({
        token: z.string().min(6).optional(),
        code: z.string().min(6).optional(),
        email: z.string().email(),
      })
      .parse(request.body);
    const token = body.token || body.code;
    if (!token) throw errors.validation("Verification code is required");
    return ok(reply, await this.service.verifyEmail(token, body.email));
  };

  resendVerification = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = z.object({ email: z.string().email() }).parse(request.body);
    return ok(reply, await this.service.resendVerificationEmail(body.email));
  };

  login = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = loginSchema.parse(request.body);
    return ok(reply, await this.service.login(body.email, body.password, body.audience));
  };

  refresh = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = z.object({ refreshToken: z.string().min(10) }).parse(request.body);
    return ok(reply, await this.service.refresh(body.refreshToken));
  };

  logout = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = z.object({ refreshToken: z.string().min(10) }).parse(request.body);
    return ok(reply, await this.service.logout(body.refreshToken));
  };

  forgot = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = z.object({ email: z.string().email() }).parse(request.body);
    return ok(reply, await this.service.forgotPassword(body.email));
  };

  reset = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = z.object({ token: z.string(), password: newPasswordSchema }).parse(request.body);
    return ok(reply, await this.service.resetPassword(body.token, body.password));
  };

  me = async (request: FastifyRequest, reply: FastifyReply) => {
    return ok(reply, request.actor);
  };

  oauth = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = z.object({
      provider: z.enum(["google", "apple", "facebook"]),
      idToken: z.string().optional(),
      accessToken: z.string().optional(),
      audience: audienceSchema,
      firstName: z.string().optional(),
      lastName: z.string().optional(),
    }).parse(request.body);
    return ok(reply, await this.service.loginWithOAuth(body));
  };

  profile = async (request: FastifyRequest, reply: FastifyReply) => {
    return ok(reply, await this.service.getProfile(request.actor!.userId));
  };

  updateProfile = async (request: FastifyRequest, reply: FastifyReply) => {
    return ok(reply, await this.service.updateProfile(request.actor!.userId, z.object({}).passthrough().parse(request.body)));
  };

  changePassword = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = z
      .object({
        currentPassword: z.string().optional(),
        nextPassword: newPasswordSchema,
      })
      .parse(request.body);
    return ok(
      reply,
      await this.service.changePassword(request.actor!.userId, body.currentPassword, body.nextPassword),
    );
  };

  verifyResetOtp = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = z.object({ email: z.string().email(), code: z.string().min(6) }).parse(request.body);
    return ok(reply, await this.service.verifyResetOtp(body.email, body.code));
  };

  deleteAccount = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = z.object({ password: z.string().min(1) }).parse(request.body);
    return ok(reply, await this.service.deleteAccount(request.actor!.userId, body.password));
  };
}
