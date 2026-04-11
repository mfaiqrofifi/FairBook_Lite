import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { BookingResponseDto } from './dto/booking-response.dto';
import { CreateBookingDto } from './dto/create-booking.dto';
import { BookingsService } from './bookings.service';

@Controller()
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Post('book')
  async createBooking(
    @Body() createBookingDto: CreateBookingDto,
  ): Promise<{ data: BookingResponseDto }> {
    const booking = await this.bookingsService.createBooking(createBookingDto);

    return {
      data: booking,
    };
  }

  @Get('booking/:id')
  async getBooking(
    @Param('id') id: string,
  ): Promise<{ data: BookingResponseDto }> {
    const booking = await this.bookingsService.getBooking(id);

    return {
      data: booking,
    };
  }
}
