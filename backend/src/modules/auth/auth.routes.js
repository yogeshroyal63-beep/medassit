const express = require("express");

const validate       = require("../../middleware/validate.middleware");
const { authLimiter } = require("../../middleware/rateLimit.middleware");
const auth           = require("../../middleware/auth.middleware");
const authValidator  = require("./auth.validator");
const authController = require("./auth.controller");

const router = express.Router();

router.post("/register", authLimiter, validate(authValidator.register), authController.register);
router.post("/login",    authLimiter, validate(authValidator.login),    authController.login);
router.post("/refresh",                                    authController.refresh);
router.get( "/me",       auth,                             authController.me);
router.post("/logout",                                     authController.logout);

module.exports = router;
