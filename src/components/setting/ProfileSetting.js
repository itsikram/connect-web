import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSelector, useDispatch } from "react-redux";
import api from "../../api/api";
import { getProfileSuccess } from "../../services/actions/profileActions";
import { showSuccessToast, showErrorToast } from "../../utils/toastUtils";
import BanglaNameField from "./BanglaNameField";
import { SettingCard, TextRow } from "./settingUi";

const EMPTY_SCHOOL = { name: "", degree: "" };
const EMPTY_WORK = { name: "", designation: "" };

const formFromProfile = (profile) => ({
  firstName: profile?.user?.firstName || "",
  surname: profile?.user?.surname || "",
  username: profile?.username || "",
  nickname: profile?.nickname || "",
  displayName: profile?.displayName || "",
  banglaName: profile?.banglaName || "",
  presentAddress: profile?.presentAddress || "",
  permanentAddress: profile?.permanentAddress || "",
  schools: (profile?.schools || []).map(({ name = "", degree = "" }) => ({ name, degree })),
  workPlaces: (profile?.workPlaces || []).map(({ name = "", designation = "" }) => ({ name, designation })),
});

// Empty lines in the school and work lists are not changes and are not saved.
const cleanForm = (form) => ({
  ...Object.fromEntries(
    Object.entries(form).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value]),
  ),
  schools: form.schools.filter((item) => item.name?.trim() || item.degree?.trim()),
  workPlaces: form.workPlaces.filter((item) => item.name?.trim() || item.designation?.trim()),
});

// Schools and workplaces: two short boxes per line, with add and remove.
const ListEditor = ({ idBase, items, empty, fields, addLabel, removeLabel, onChange }) => (
  <>
    {items.map((item, index) => (
      <div className="set-list-item" key={index}>
        {fields.map((field) => (
          <label key={field.key} className="set-list-field">
            <span>{field.label}</span>
            <input
              type="text"
              id={`${idBase}-${field.key}-${index}`}
              className="set-input"
              value={item[field.key] || ""}
              placeholder={field.placeholder}
              onChange={(event) =>
                onChange(items.map((other, i) => (i === index ? { ...other, [field.key]: event.target.value } : other)))
              }
            />
          </label>
        ))}
        <button
          type="button"
          className="set-icon-btn remove"
          aria-label={`${removeLabel} ${index + 1}`}
          onClick={() => onChange(items.filter((_, i) => i !== index))}
        >
          <i className="fas fa-times" aria-hidden="true"></i>
        </button>
      </div>
    ))}
    <button type="button" className="set-add-btn" onClick={() => onChange([...items, { ...empty }])}>
      <i className="fas fa-plus" aria-hidden="true"></i>
      {addLabel}
    </button>
  </>
);

const ProfileSetting = () => {
  const myProfile = useSelector((state) => state.profile);
  const dispatch = useDispatch();
  const [saved, setSaved] = useState(() => formFromProfile(myProfile));
  const [form, setForm] = useState(saved);
  const [isSaving, setIsSaving] = useState(false);

  // Fill the form when the profile first loads (or the account changes), not on
  // every background profile refresh, which would wipe what the user is typing.
  useEffect(() => {
    if (!myProfile?.user) return;
    const next = formFromProfile(myProfile);
    setSaved(next);
    setForm(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myProfile?._id, Boolean(myProfile?.user)]);

  const set = useCallback((key, value) => setForm((prev) => ({ ...prev, [key]: value })), []);
  const onInput = (event) => set(event.target.name, event.target.value);
  const onBangla = useCallback((banglaName) => set("banglaName", banglaName), [set]);

  const isChanged = useMemo(
    () => JSON.stringify(cleanForm(form)) !== JSON.stringify(cleanForm(saved)),
    [form, saved],
  );

  const handleSubmit = async (event) => {
    event.preventDefault();
    const payload = cleanForm(form);
    if (!payload.firstName) {
      showErrorToast("Please enter your first name");
      document.getElementById("firstName")?.focus();
      return;
    }
    if (!payload.username) {
      showErrorToast("Please enter a username");
      document.getElementById("username")?.focus();
      return;
    }
    setIsSaving(true);
    try {
      const res = await api.post("/profile/update", payload);
      if (res.status !== 200) throw new Error("Unexpected response");
      dispatch(getProfileSuccess(res.data));
      setSaved(payload);
      setForm(payload);
      showSuccessToast("Profile saved");
    } catch (error) {
      console.error("Error updating profile:", error);
      showErrorToast(error?.response?.data?.message || "Your profile didn't save. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const text = (name, label, props = {}) => (
    <TextRow id={name} name={name} label={label} value={form[name]} onChange={onInput} {...props} />
  );

  return (
    <form onSubmit={handleSubmit}>
      <SettingCard title="Name" className="grid">
        {text("firstName", "First name", { autoComplete: "given-name" })}
        {text("surname", "Surname", { autoComplete: "family-name" })}
        {text("username", "Username", {
          prefix: "@",
          autoComplete: "username",
          autoCapitalize: "none",
          spellCheck: false,
          maxLength: 64,
          "data-voice-input": "false",
          tip: "The address of your profile: connect-bd.online/username. Nobody else can have the same one, and old links stop working if you change it.",
        })}
        {text("nickname", "Nickname", {
          tip: "Shown in brackets after your name on your profile. People can also find you by it.",
        })}
        {text("displayName", "Display name", {
          tip: "The name on your comments and in your own menu. Everywhere else your first name and surname are shown.",
        })}
        <BanglaNameField value={form.banglaName} onChange={onBangla} />
      </SettingCard>

      <SettingCard title="Address" className="grid">
        {text("presentAddress", "Where you live now", {
          tip: "Shown on your profile, and in chat info when your location is off.",
        })}
        {text("permanentAddress", "Home address", {
          tip: "Your permanent address, for example your family home. Shown on your profile. Leave it empty to keep it private.",
        })}
      </SettingCard>

      <SettingCard id="educationCard" title="Education">
        <ListEditor
          idBase="school"
          items={form.schools}
          empty={EMPTY_SCHOOL}
          fields={[
            { key: "name", label: "School", placeholder: "School or university" },
            { key: "degree", label: "Degree", placeholder: "For example BSc" },
          ]}
          addLabel="Add school"
          removeLabel="Remove school"
          onChange={(schools) => set("schools", schools)}
        />
      </SettingCard>

      <SettingCard id="workCard" title="Work">
        <ListEditor
          idBase="work"
          items={form.workPlaces}
          empty={EMPTY_WORK}
          fields={[
            { key: "name", label: "Company", placeholder: "Company name" },
            { key: "designation", label: "Job", placeholder: "For example Teacher" },
          ]}
          addLabel="Add workplace"
          removeLabel="Remove workplace"
          onChange={(workPlaces) => set("workPlaces", workPlaces)}
        />
      </SettingCard>

      {isChanged || isSaving ? (
        <div className="set-savebar">
          <span>Changes not saved</span>
          <button type="button" className="set-btn" onClick={() => setForm(saved)} disabled={isSaving}>
            Undo
          </button>
          <button type="submit" className="set-btn primary" disabled={isSaving}>
            {isSaving ? "Saving…" : "Save"}
          </button>
        </div>
      ) : null}
    </form>
  );
};

export default ProfileSetting;
