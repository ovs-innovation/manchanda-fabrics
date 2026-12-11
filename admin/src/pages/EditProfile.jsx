import React, { useContext, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Button, Input } from "@windmill/react-ui";
import { useTranslation } from "react-i18next";
import { FiEye, FiEyeOff, FiLock } from "react-icons/fi";

//internal import
import { AdminContext } from "@/context/AdminContext";
import useStaffSubmit from "@/hooks/useStaffSubmit";
import AdminServices from "@/services/AdminServices";
import { notifyError, notifySuccess } from "@/utils/toast";
import PageTitle from "@/components/common/PageTitle";
import LabelArea from "@/components/form/selectOption/LabelArea";
import Uploader from "@/components/image-uploader/Uploader";
import InputArea from "@/components/form/input/InputArea";
import Error from "@/components/form/others/Error";
import SelectRole from "@/components/form/selectOption/SelectRole";
import AnimatedContent from "@/components/common/AnimatedContent";

const EditProfile = () => {
  const { t } = useTranslation();
  const {
    state: { adminInfo },
  } = useContext(AdminContext);

  const { register, handleSubmit, onSubmit, errors, imageUrl, setImageUrl } =
    useStaffSubmit(adminInfo._id);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPwd, setShowCurrentPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [pwdLoading, setPwdLoading] = useState(false);
  const location = useLocation();

  useEffect(() => {
    if (location.hash === "#change-password") {
      setTimeout(() => {
        document.getElementById("change-password")?.scrollIntoView({ behavior: "smooth" });
      }, 150);
    }
  }, [location.hash]);

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    if (!currentPassword || !newPassword || !confirmPassword) {
      notifyError("Please fill all password fields.");
      return;
    }
    if (newPassword.length < 8) {
      notifyError("New password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      notifyError("New password and confirm password do not match.");
      return;
    }

    try {
      setPwdLoading(true);
      const res = await AdminServices.changePassword({
        currentPassword,
        newPassword,
        confirmPassword,
      });
      notifySuccess(res?.message || "Password updated successfully!");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      notifyError(err?.response?.data?.message || err?.message || "Failed to update password.");
    } finally {
      setPwdLoading(false);
    }
  };

  return (
    <>
      <PageTitle> {t("EditProfile")} </PageTitle>
      <AnimatedContent>
        <div className="container p-6 mx-auto bg-white  dark:bg-gray-800 dark:text-gray-200 rounded-lg">
          <form onSubmit={handleSubmit(onSubmit)}>
            <div className="p-6 flex-grow scrollbar-hide w-full max-h-full">
              <div className="grid grid-cols-6 gap-3 md:gap-5 xl:gap-6 lg:gap-6 mb-6">
                <LabelArea label={t("ProfilePicture")} />
                <div className="col-span-8 sm:col-span-4">
                  <Uploader
                    imageUrl={imageUrl}
                    setImageUrl={setImageUrl}
                    folder="customer"
                  />
                </div>
              </div>

              <div className="grid grid-cols-6 gap-3 md:gap-5 xl:gap-6 lg:gap-6 mb-6">
                <LabelArea label={t("ProfileName")} />
                <div className="col-span-8 sm:col-span-4">
                  <InputArea
                    required={true}
                    register={register}
                    label="Name"
                    name="name"
                    type="text"
                    placeholder="Your Name"
                  />
                  <Error errorName={errors.name} />
                </div>
              </div>

              <div className="grid grid-cols-6 gap-3 md:gap-5 xl:gap-6 lg:gap-6 mb-6">
                <LabelArea label={t("ProfileEmail")} />
                <div className="col-span-8 sm:col-span-4">
                  <InputArea
                    required={true}
                    register={register}
                    label="Email"
                    name="email"
                    type="text"
                    placeholder="Email"
                  />
                  <Error errorName={errors.email} />
                </div>
              </div>

              <div className="grid grid-cols-6 gap-3 md:gap-5 xl:gap-6 lg:gap-6 mb-6">
                <LabelArea label={t("ProfileContactNumber")} />
                <div className="col-span-8 sm:col-span-4">
                  <InputArea
                    required={true}
                    register={register}
                    label="Contact Number"
                    name="phone"
                    type="text"
                    placeholder="Contact Number"
                  />
                  <Error errorName={errors.phone} />
                </div>
              </div>

              <div className="grid grid-cols-6 gap-3 md:gap-5 xl:gap-6 lg:gap-6 mb-6">
                <LabelArea label={t("ProfileYourRole")} />
                <div className="col-span-8 sm:col-span-4">
                  <SelectRole register={register} label="Role" name="role" />
                  <Error errorName={errors.role} />
                </div>
              </div>
            </div>

            <div className="flex flex-row-reverse pr-6 pb-6">
              <Button type="submit" className="h-12 px-6">
                {t("updateProfile")}
              </Button>
            </div>
          </form>
        </div>

        {/* Change / Reset Admin Password Section */}
        <div
          id="change-password"
          className="container p-6 mx-auto bg-white dark:bg-gray-800 dark:text-gray-200 rounded-lg mt-6"
        >
          <div className="px-6 pt-2 pb-4 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2.5">
            <FiLock className="w-5 h-5 text-store-500" />
            <div>
              <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100">
                Change / Reset Password
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Update your admin account password anytime. Use at least 8 characters.
              </p>
            </div>
          </div>

          <form onSubmit={handlePasswordChange}>
            <div className="p-6 flex-grow w-full">
              <div className="grid grid-cols-6 gap-3 md:gap-5 xl:gap-6 lg:gap-6 mb-6">
                <LabelArea label="Current Password" />
                <div className="col-span-8 sm:col-span-4 relative">
                  <Input
                    type={showCurrentPwd ? "text" : "password"}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Enter current password"
                    autoComplete="current-password"
                    className="h-12 p-2 pr-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPwd((p) => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700 dark:text-gray-400"
                    aria-label={showCurrentPwd ? "Hide password" : "Show password"}
                  >
                    {showCurrentPwd ? <FiEyeOff className="w-5 h-5" /> : <FiEye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-6 gap-3 md:gap-5 xl:gap-6 lg:gap-6 mb-6">
                <LabelArea label="New Password" />
                <div className="col-span-8 sm:col-span-4 relative">
                  <Input
                    type={showNewPwd ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    autoComplete="new-password"
                    className="h-12 p-2 pr-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPwd((p) => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700 dark:text-gray-400"
                    aria-label={showNewPwd ? "Hide password" : "Show password"}
                  >
                    {showNewPwd ? <FiEyeOff className="w-5 h-5" /> : <FiEye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-6 gap-3 md:gap-5 xl:gap-6 lg:gap-6 mb-6">
                <LabelArea label="Confirm New Password" />
                <div className="col-span-8 sm:col-span-4 relative">
                  <Input
                    type={showConfirmPwd ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    autoComplete="new-password"
                    className="h-12 p-2 pr-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPwd((p) => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700 dark:text-gray-400"
                    aria-label={showConfirmPwd ? "Hide password" : "Show password"}
                  >
                    {showConfirmPwd ? <FiEyeOff className="w-5 h-5" /> : <FiEye className="w-5 h-5" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-row-reverse pr-6 pb-4">
              <Button disabled={pwdLoading} type="submit" className="h-12 px-6">
                {pwdLoading ? "Updating..." : "Update Password"}
              </Button>
            </div>
          </form>
        </div>
      </AnimatedContent>
    </>
  );
};

export default EditProfile;
