import { Button, Input } from "@windmill/react-ui";
import React, { useRef, useState } from "react";
import { Link, useHistory } from "react-router-dom";
import { useParams } from "react-router";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { FiEye, FiEyeOff } from "react-icons/fi";

//internal import
import Error from "@/components/form/others/Error";
import LabelArea from "@/components/form/selectOption/LabelArea";
import AdminServices from "@/services/AdminServices";
import { notifyError, notifySuccess } from "@/utils/toast";
import { ADMIN_BRAND_LOGO } from "@/utils/cloudinaryUrl";

const ResetPassword = () => {
  const { t } = useTranslation();
  const { token } = useParams();
  const history = useHistory();
  const password = useRef("");
  const [loading, setLoading] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm();

  password.current = watch("newPassword");

  const submitHandler = ({ newPassword }) => {
    setLoading(true);

    AdminServices.resetPassword({ newPassword, token })
      .then((res) => {
        setLoading(false);
        notifySuccess(res.message || "Password reset successful!");
        setTimeout(() => {
          history.replace("/login");
        }, 1500);
      })
      .catch((err) => {
        setLoading(false);
        notifyError(err?.response?.data?.message || err?.message || "Something went wrong");
      });
  };

  return (
    <div className="flex items-center min-h-screen p-6 bg-store-50 dark:bg-store-900">
      <div className="flex-1 h-full max-w-2xl mx-auto overflow-hidden bg-white rounded-lg shadow-xl border border-store-200 dark:bg-store-900 dark:border-store-700/40">
        <div className="flex flex-col overflow-y-auto">
          <div className="w-full flex justify-center p-6">
            <img
              aria-hidden="true"
              className="object-contain h-20 w-20"
              src={ADMIN_BRAND_LOGO}
              alt="Manchanda Fabrics"
            />
          </div>
          <main className="flex items-center justify-center p-6 sm:p-12">
            <div className="w-full max-w-sm">
              <h1 className="mb-4 text-xl font-semibold text-store-800 dark:text-store-100 text-center">
                {t("ResetPassword")}
              </h1>

              <form onSubmit={handleSubmit(submitHandler)}>
                <LabelArea label="Password" />
                <div className="relative">
                  <Input
                    label="Password"
                    name="newPassword"
                    type={showNewPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Minimum 8 characters"
                    className="mr-2 h-12 p-2 pr-10"
                    {...register("newPassword", {
                      required: "You must specify a password",
                      minLength: {
                        value: 8,
                        message: "Password must have at least 8 characters",
                      },
                    })}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700 dark:text-gray-400"
                    aria-label={showNewPassword ? "Hide password" : "Show password"}
                  >
                    {showNewPassword ? <FiEyeOff className="h-5 w-5" /> : <FiEye className="h-5 w-5" />}
                  </button>
                </div>
                <Error errorName={errors.newPassword} />
                <div className="mt-6"></div>
                <LabelArea label="Confirm Password" />
                <div className="relative">
                  <Input
                    label="Confirm Password"
                    name="confirm_password"
                    type={showConfirmPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder={t("ConfirmPassword")}
                    className="mr-2 h-12 p-2 pr-10"
                    {...register("confirm_password", {
                      required: "Please confirm your password",
                      validate: (value) =>
                        value === password.current ||
                        "The passwords do not match",
                    })}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700 dark:text-gray-400"
                    aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                  >
                    {showConfirmPassword ? <FiEyeOff className="h-5 w-5" /> : <FiEye className="h-5 w-5" />}
                  </button>
                </div>
                <Error errorName={errors.confirm_password} />

                <Button
                  disabled={loading}
                  type="submit"
                  block
                  className="mt-4 h-12"
                >
                  {loading ? "Resetting..." : t("Reset")}
                </Button>
              </form>
              <p className="mt-4 text-center">
                <Link
                  className="text-sm font-medium text-store-500 dark:text-store-400 hover:underline"
                  to="/login"
                >
                  {t("AlreadyAccount")}
                </Link>
              </p>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
};

export default ResetPassword;
