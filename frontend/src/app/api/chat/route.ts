import { getStaffChat, postStaffChat } from "@/features/chat/server/chat-api";

export const dynamic = "force-dynamic";

export const GET = getStaffChat;
export const POST = postStaffChat;
