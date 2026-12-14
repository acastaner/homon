using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Homon.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddTempoAlerts : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateOnly>(
                name: "TempoDay",
                table: "AlertNotifications",
                type: "date",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "UX_AlertNotifications_Kind_TempoDay",
                table: "AlertNotifications",
                columns: new[] { "Kind", "TempoDay" },
                unique: true,
                filter: "\"TempoDay\" IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "UX_AlertNotifications_Kind_TempoDay",
                table: "AlertNotifications");

            migrationBuilder.DropColumn(
                name: "TempoDay",
                table: "AlertNotifications");
        }
    }
}
