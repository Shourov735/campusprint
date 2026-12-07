import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import { toAuthUser, type MemoryStore } from "../store/memoryStore";
import type { AuthUser } from "../types/domain";

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim() &&
      process.env.GOOGLE_CALLBACK_URL?.trim()
  );
}

export function configurePassport(store: MemoryStore) {
  const passportInstance = new passport.Passport();

  passportInstance.serializeUser((user, done) => {
    done(null, (user as AuthUser).id);
  });

  passportInstance.deserializeUser((id: string, done) => {
    const found = store.findUserById(id);
    if (!found) {
      done(null, false);
      return;
    }
    done(null, toAuthUser(found));
  });

  if (isGoogleOAuthConfigured()) {
    passportInstance.use(
      new GoogleStrategy(
        {
          clientID: process.env.GOOGLE_CLIENT_ID!.trim(),
          clientSecret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
          callbackURL: process.env.GOOGLE_CALLBACK_URL!.trim()
        },
        (_accessToken, _refreshToken, profile, done) => {
          try {
            const googleId = profile.id;
            const email = profile.emails?.[0]?.value?.trim().toLowerCase();
            const displayName = profile.displayName?.trim() || email || "CampusPrint User";

            if (!email) {
              done(new Error("Google account did not return an email address."));
              return;
            }

            let user = store.findUserByGoogleId(googleId);
            if (!user) {
              const existingByEmail = store.findUserByEmail(email);
              if (existingByEmail) {
                user = store.updateUser(existingByEmail.id, { googleId })!;
              } else {
                user = store.createUser({
                  id: store.generateId("usr"),
                  name: displayName,
                  email,
                  googleId,
                  role: "STUDENT",
                  createdAt: new Date().toISOString()
                });
              }
            }

            done(null, toAuthUser(user));
          } catch (err) {
            done(err as Error);
          }
        }
      )
    );
  }

  return passportInstance;
}
