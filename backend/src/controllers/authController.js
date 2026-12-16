import bcrypt from "bcrypt";
import User from "../models/User.js";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import Session from "../models/Session.js";

const ACCESS_TOKEN_TTL = "15m"; // thời gian hết hạn access token, thường là dưới 15m
const REFRESH_TOKEN_TTL = 14 * 24 * 60 * 60 * 1000; // 14 ngày

// Chỉ nhận chuỗi chữ. Nếu không kiểm tra, người xấu có thể gửi lên 1 object như
// { "$ne": null } (nghĩa là "khác null"), MongoDB sẽ hiểu đó là điều kiện tìm kiếm
// và trả về bản ghi đầu tiên tìm được, ví dụ phiên đăng nhập của người khác.
// cookie-parser còn tự đổi cookie dạng "j:{...}" thành object, nên cookie cũng phải kiểm tra
const isNonEmptyString = (value) =>
  typeof value === "string" && value.length > 0;

export const signUp = async (req, res) => {
  try {
    const { username, password, email, firstName, lastName } = req.body ?? {};
    if (
      ![username, password, email, firstName, lastName].every(isNonEmptyString)
    ) {
      return res.status(400).json({
        message:
          "Không thể thiếu username, password, email, firstname, lastname",
      });
    }

    // Kiểm tra username tồn tại chưa
    const duplicate = await User.findOne({ username });

    if (duplicate) {
      return res.status(409).json({ message: "username đã tồn tại" });
    }

    // Kiểm tra email đã có ai dùng chưa (trong model User, email cũng không được trùng).
    // Không kiểm tra thì MongoDB báo lỗi trùng khoá và người dùng chỉ thấy "Lỗi hệ thống"
    const duplicateEmail = await User.findOne({ email });

    if (duplicateEmail) {
      return res.status(409).json({ message: "Email đã được sử dụng" });
    }

    // Mã hóa password
    const hashedPassword = await bcrypt.hash(password, 10); //salt = 10, số lần bcrypt thực hiện để mã hóa

    // Tạo user mới
    await User.create({
      username,
      hashedPassword,
      email,
      displayName: `${lastName} ${firstName}`,
    });

    // Return
    return res.sendStatus(204);
  } catch (error) {
    console.error("Lỗi khi gọi signUp", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const signIn = async (req, res) => {
  try {
    // Lấy inputs (username, password)
    const { username, password } = req.body ?? {};
    if (!isNonEmptyString(username) || !isNonEmptyString(password)) {
      return res.status(400).json({ message: "Thiếu username hoặc password." });
    }

    // Lấy hashedPassword trong db để so với password input
    const user = await User.findOne({ username });
    if (!user) {
      return res
        .status(401)
        .json({ message: "username hoặc password không chính xác." });
    }

    // Kiểm tra password
    const passwordCorrect = await bcrypt.compare(password, user.hashedPassword);

    if (!passwordCorrect) {
      return res
        .status(401)
        .json({ message: "username hoặc password không chính xác." });
    }

    // Nếu khớp, tạo accessToken với JWT
    const accessToken = jwt.sign(
      { userId: user._id },
      process.env.ACCESS_TOKEN_SECRET,
      { expiresIn: ACCESS_TOKEN_TTL },
    );

    // Tạo refresh token
    const refreshToken = crypto.randomBytes(64).toString("hex");

    // Tạo session mới để lưu refresh token
    await Session.create({
      userId: user._id,
      refreshToken,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL),
    });

    // Trả refresh token về trong cookie
    res.cookie("refreshToken", refreshToken, {
      httpOnly: true,
      secure: true,
      sameSite: "none", // backend, frontend deploy riêng
      maxAge: REFRESH_TOKEN_TTL,
    });

    // Trả access token về trong res
    return res
      .status(200)
      .json({ message: `User ${user.displayName} đã logged in!`, accessToken });
  } catch (error) {
    console.error("Lỗi khi gọi signIn", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const signOut = async (req, res) => {
  try {
    // lấy refresh token từ cookie
    const token = req.cookies?.refreshToken;

    if (isNonEmptyString(token)) {
      // xóa refresh token trong session
      await Session.deleteOne({ refreshToken: token });

      // xóa cookie
      res.clearCookie("refreshToken");
    }

    return res.sendStatus(204);
  } catch (error) {
    console.error("Lỗi khi gọi signsignOut", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// tạo access token mới từ refresh token
export const refreshToken = async (req, res) => {
  try {
    // lấy refresh token từ cookie
    const token = req.cookies?.refreshToken;
    if (!isNonEmptyString(token)) {
      return res.status(401).json({ message: "Token không tồn tại." });
    }

    // so với refresh token trong database
    const session = await Session.findOne({ refreshToken: token });

    if (!session) {
      return res
        .status(403)
        .json({ message: "Token không hợp lệ hoặc đã hết hạn" });
    }

    // kiểm tra hết hạn chưa
    if (session.expiresAt < new Date()) {
      return res.status(403).json({ message: "Token đã hết hạn" });
    }

    // tạo access token mới
    const accessToken = jwt.sign(
      { userId: session.userId },
      process.env.ACCESS_TOKEN_SECRET,
      { expiresIn: ACCESS_TOKEN_TTL },
    );

    // return
    return res.status(200).json({ accessToken });
  } catch (error) {
    console.error("Lỗi khi gọi refresh token", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
