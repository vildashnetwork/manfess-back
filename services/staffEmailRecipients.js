import User from "../models/User.js";

export const STAFF_EMAIL_ROLES = ["admin", "super_admin", "teacher", "bursar"];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function findStaffEmailRecipients({ section, roles = STAFF_EMAIL_ROLES, userIds = [] }) {
    const selectedRoles = [...new Set(roles.filter((role) => STAFF_EMAIL_ROLES.includes(role)))];
    const selectedUserIds = [...new Set(userIds)];
    const selectors = [];
    if (selectedRoles.length) selectors.push({ role: { $in: selectedRoles } });
    if (selectedUserIds.length) selectors.push({ _id: { $in: selectedUserIds } });
    if (!selectors.length) return { users: [], recipients: [] };

    const users = await User.find({
        section,
        role: { $in: STAFF_EMAIL_ROLES },
        isActive: { $ne: false },
        $or: selectors
    })
        .select("_id name username role +email")
        .sort({ name: 1 });

    const recipientsByEmail = new Map();
    for (const user of users) {
        const email = String(user.email || "").trim().toLowerCase();
        if (EMAIL_PATTERN.test(email) && !recipientsByEmail.has(email)) {
            recipientsByEmail.set(email, { email, name: user.name });
        }
    }
    return { users, recipients: [...recipientsByEmail.values()] };
}
